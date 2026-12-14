using System.Net;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using MemoryAtelierBackend.DTOs;
using Microsoft.Extensions.Options;
using SixLabors.ImageSharp;
using SixLabors.ImageSharp.Formats.Webp;
using SixLabors.ImageSharp.Processing;

namespace MemoryAtelierBackend.Services;

public class SupabaseStorageService(
    HttpClient httpClient,
    IOptions<SupabaseSettings> settingsOptions,
    ILogger<SupabaseStorageService> logger)
{
    private readonly SupabaseSettings _settings = settingsOptions.Value;

    // Снимките от клиенти (телефони и т.н.) често са по няколко MB — това взриви LCP-то на сайта
    // (виж PageSpeed: 60+ MB картинки на начална страница). Преоразмеряваме и компресираме преди upload.
    private const int MaxDimension = 1920;
    // Малка "-thumb" версия за решетки/миниатюри — Supabase-ият image-transformation endpoint (render/image)
    // се оказа недостъпен за проекта (403), затова генерираме статична миниатюра сами при качване.
    private const int ThumbnailMaxDimension = 480;
    // Средна "-medium" версия за голямата снимка на продуктовата страница и слайдшоуто —
    // достатъчно остра за кутията на снимката, но няколко пъти по-лека от оригинала.
    private const int MediumMaxDimension = 1000;
    private const int WebpQuality = 80;

    public bool IsConfigured =>
        !string.IsNullOrWhiteSpace(_settings.ProjectUrl) &&
        !string.IsNullOrWhiteSpace(_settings.ServiceRoleKey) &&
        !string.IsNullOrWhiteSpace(_settings.StorageBucket);

    public async Task<string> UploadImageAsync(IFormFile file, CancellationToken cancellationToken = default)
    {
        if (!IsConfigured)
        {
            throw new InvalidOperationException("Supabase storage is not configured.");
        }

        await EnsureBucketExistsAsync(cancellationToken);

        var (mainStream, thumbStream, mediumStream, contentType, extension) = await PrepareImageAsync(file, cancellationToken);
        using (mainStream)
        using (thumbStream)
        using (mediumStream)
        {
            var objectPath = $"products/{DateTime.UtcNow:yyyy/MM}/{Guid.NewGuid()}{extension}";
            await UploadObjectAsync(_settings.StorageBucket, objectPath, mainStream, contentType, upsert: false, cancellationToken);

            if (thumbStream != null)
            {
                try
                {
                    await UploadObjectAsync(_settings.StorageBucket, ToThumbnailPath(objectPath), thumbStream, contentType, upsert: false, cancellationToken);
                }
                catch (Exception ex)
                {
                    // не чупим целия upload заради миниатюрата — фронтендът пада обратно на основната снимка при 404
                    logger.LogWarning(ex, "Thumbnail upload failed for {ObjectPath}, continuing without it.", objectPath);
                }
            }

            if (mediumStream != null)
            {
                try
                {
                    await UploadObjectAsync(_settings.StorageBucket, ToVariantPath(objectPath, "-medium"), mediumStream, contentType, upsert: false, cancellationToken);
                }
                catch (Exception ex)
                {
                    logger.LogWarning(ex, "Medium image upload failed for {ObjectPath}, continuing without it.", objectPath);
                }
            }

            return $"{_settings.ProjectUrl.TrimEnd('/')}/storage/v1/object/public/{_settings.StorageBucket}/{objectPath}";
        }
    }

    // GIF-овете (може да са анимирани) се качват непроменени, без миниатюра; всичко останало се
    // преоразмерява до MaxDimension и се пренакодира в WebP, плюс отделна ThumbnailMaxDimension "-thumb" версия.
    private static async Task<(Stream MainStream, Stream? ThumbStream, Stream? MediumStream, string ContentType, string Extension)> PrepareImageAsync(
        IFormFile file, CancellationToken cancellationToken)
    {
        if (file.ContentType == "image/gif")
        {
            return (file.OpenReadStream(), null, null, file.ContentType, Path.GetExtension(file.FileName));
        }

        await using var source = file.OpenReadStream();
        using var image = await Image.LoadAsync(source, cancellationToken);

        // Телефонните снимки носят ориентацията в EXIF; WebP кодирането я губи, затова я прилагаме преди преоразмеряване.
        // Голямата версия се смалява първо, а medium и thumb се правят от нея — по-малък вход, по-малко работа за процесора.
        image.Mutate(x => x.AutoOrient().Resize(new ResizeOptions
        {
            Mode = ResizeMode.Max,
            Size = new Size(MaxDimension, MaxDimension)
        }));

        using var mediumImage = image.Clone(x => x.Resize(new ResizeOptions
        {
            Mode = ResizeMode.Max,
            Size = new Size(MediumMaxDimension, MediumMaxDimension)
        }));
        using var thumbImage = mediumImage.Clone(x => x.Resize(new ResizeOptions
        {
            Mode = ResizeMode.Max,
            Size = new Size(ThumbnailMaxDimension, ThumbnailMaxDimension)
        }));

        var encoder = new WebpEncoder { Quality = WebpQuality };
        var output = new MemoryStream();
        var mediumOutput = new MemoryStream();
        var thumbOutput = new MemoryStream();
        await image.SaveAsync(output, encoder, cancellationToken);
        await mediumImage.SaveAsync(mediumOutput, encoder, cancellationToken);
        await thumbImage.SaveAsync(thumbOutput, encoder, cancellationToken);
        output.Position = 0;
        mediumOutput.Position = 0;
        thumbOutput.Position = 0;
        return (output, thumbOutput, mediumOutput, "image/webp", ".webp");
    }

    // Преоразмерява "на място" стари снимки, качени преди MaxDimension/WebP логиката по-горе — тегли текущия
    // обект, смалява го ако е над MaxDimension и го качва обратно на СЪЩИЯ path (x-upsert), така че URL-ът в
    // базата да не се променя. Освен това (винаги, дори когато основната снимка вече е ОК) генерира и качва
    // липсващата "-thumb" companion версия, използвана от фронтенда за решетки/миниатюри.
    public async Task<ImageReprocessResult> ReprocessIfOversizedAsync(string publicImageUrl, CancellationToken cancellationToken = default)
    {
        const string marker = "/storage/v1/object/public/";
        var idx = publicImageUrl.IndexOf(marker, StringComparison.Ordinal);
        if (idx == -1) return ImageReprocessResult.Skipped;

        var rest = publicImageUrl[(idx + marker.Length)..];
        var slashIdx = rest.IndexOf('/');
        if (slashIdx == -1) return ImageReprocessResult.Skipped;
        var bucket = rest[..slashIdx];
        var objectPath = rest[(slashIdx + 1)..];

        using var getResponse = await httpClient.GetAsync(publicImageUrl, cancellationToken);
        if (!getResponse.IsSuccessStatusCode) return ImageReprocessResult.Failed;

        var originalBytes = await getResponse.Content.ReadAsByteArrayAsync(cancellationToken);
        var contentType = getResponse.Content.Headers.ContentType?.MediaType ?? "application/octet-stream";

        Image image;
        try
        {
            using var sourceStream = new MemoryStream(originalBytes);
            image = await Image.LoadAsync(sourceStream, cancellationToken);
        }
        catch
        {
            return ImageReprocessResult.Failed;
        }

        using (image)
        {
            var wasOversized = image.Width > MaxDimension || image.Height > MaxDimension;
            var format = image.Metadata.DecodedImageFormat;

            try
            {
                using var thumbImage = image.Clone(x => x.Resize(new ResizeOptions
                {
                    Mode = ResizeMode.Max,
                    Size = new Size(ThumbnailMaxDimension, ThumbnailMaxDimension)
                }));
                using var thumbOutput = new MemoryStream();
                if (format != null) await thumbImage.SaveAsync(thumbOutput, format, cancellationToken);
                else await thumbImage.SaveAsync(thumbOutput, new WebpEncoder { Quality = WebpQuality }, cancellationToken);
                thumbOutput.Position = 0;
                await UploadObjectAsync(bucket, ToThumbnailPath(objectPath), thumbOutput, contentType, upsert: true, cancellationToken);
            }
            catch (Exception ex)
            {
                logger.LogWarning(ex, "Thumbnail generation/upload failed for {ObjectPath}", objectPath);
            }

            // Същото за "-medium" версията — backfill за снимките, качени преди нея.
            try
            {
                using var mediumImage = image.Clone(x => x.Resize(new ResizeOptions
                {
                    Mode = ResizeMode.Max,
                    Size = new Size(MediumMaxDimension, MediumMaxDimension)
                }));
                using var mediumOutput = new MemoryStream();
                if (format != null) await mediumImage.SaveAsync(mediumOutput, format, cancellationToken);
                else await mediumImage.SaveAsync(mediumOutput, new WebpEncoder { Quality = WebpQuality }, cancellationToken);
                mediumOutput.Position = 0;
                await UploadObjectAsync(bucket, ToVariantPath(objectPath, "-medium"), mediumOutput, contentType, upsert: true, cancellationToken);
            }
            catch (Exception ex)
            {
                logger.LogWarning(ex, "Medium image generation/upload failed for {ObjectPath}", objectPath);
            }

            if (!wasOversized)
            {
                return ImageReprocessResult.AlreadyOptimized;
            }

            image.Mutate(x => x.Resize(new ResizeOptions
            {
                Mode = ResizeMode.Max,
                Size = new Size(MaxDimension, MaxDimension)
            }));

            using var output = new MemoryStream();
            if (format != null) await image.SaveAsync(output, format, cancellationToken);
            else await image.SaveAsync(output, new WebpEncoder { Quality = WebpQuality }, cancellationToken);
            output.Position = 0;

            try
            {
                await UploadObjectAsync(bucket, objectPath, output, contentType, upsert: true, cancellationToken);
            }
            catch
            {
                return ImageReprocessResult.Failed;
            }

            return ImageReprocessResult.Reprocessed;
        }
    }

    private static string ToThumbnailPath(string objectPath) => ToVariantPath(objectPath, "-thumb");

    private static string ToVariantPath(string objectPath, string suffix)
    {
        var dot = objectPath.LastIndexOf('.');
        return dot == -1 ? objectPath + suffix : objectPath[..dot] + suffix + objectPath[dot..];
    }

    private async Task UploadObjectAsync(string bucket, string objectPath, Stream content, string contentType, bool upsert, CancellationToken cancellationToken)
    {
        var uploadUrl = $"{_settings.ProjectUrl.TrimEnd('/')}/storage/v1/object/{bucket}/{objectPath}";

        using var streamContent = new StreamContent(content);
        streamContent.Headers.ContentType = new MediaTypeHeaderValue(contentType);

        using var request = new HttpRequestMessage(HttpMethod.Post, uploadUrl) { Content = streamContent };
        AddAuthHeaders(request.Headers);
        request.Headers.TryAddWithoutValidation("x-upsert", upsert ? "true" : "false");
        // Новите файлове имат уникално (GUID) име и не се променят — браузърът и CDN-ът ги пазят една година.
        // При upsert (презаписване на същия път) оставяме кратък срок, за да се види новата версия.
        request.Headers.TryAddWithoutValidation("cache-control", upsert ? "max-age=3600" : "max-age=31536000");

        using var response = await httpClient.SendAsync(request, cancellationToken);
        if (!response.IsSuccessStatusCode)
        {
            var body = await response.Content.ReadAsStringAsync(cancellationToken);
            logger.LogError("Supabase storage upload failed for {ObjectPath} with status {StatusCode}: {Body}", objectPath, response.StatusCode, body);
            throw new InvalidOperationException("Image upload to Supabase Storage failed.");
        }
    }

    private async Task EnsureBucketExistsAsync(CancellationToken cancellationToken)
    {
        var bucketUrl = $"{_settings.ProjectUrl.TrimEnd('/')}/storage/v1/bucket";
        using var request = new HttpRequestMessage(HttpMethod.Post, bucketUrl);
        AddAuthHeaders(request.Headers);

        var payload = new
        {
            id = _settings.StorageBucket,
            name = _settings.StorageBucket,
            @public = true,
            allowed_mime_types = new[] { "image/jpeg", "image/png", "image/webp", "image/gif" }
        };

        request.Content = new StringContent(JsonSerializer.Serialize(payload), Encoding.UTF8, "application/json");

        using var response = await httpClient.SendAsync(request, cancellationToken);
        if (response.IsSuccessStatusCode || response.StatusCode == HttpStatusCode.Conflict)
        {
            return;
        }

        var body = await response.Content.ReadAsStringAsync(cancellationToken);
        logger.LogWarning("Supabase bucket ensure failed with status {StatusCode}: {Body}", response.StatusCode, body);
    }

    private void AddAuthHeaders(HttpRequestHeaders headers)
    {
        headers.Authorization = new AuthenticationHeaderValue("Bearer", _settings.ServiceRoleKey);
        headers.TryAddWithoutValidation("apikey", _settings.ServiceRoleKey);
    }
}

public enum ImageReprocessResult { Reprocessed, AlreadyOptimized, Skipped, Failed }
