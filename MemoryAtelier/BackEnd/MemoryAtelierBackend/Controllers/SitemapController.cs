using System.Text;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.OutputCaching;
using Microsoft.EntityFrameworkCore;
using MemoryAtelierBackend.Data;

namespace MemoryAtelierBackend.Controllers;

// Извън /api префикса нарочно — sitemap.xml трябва да е достъпен на кореновия адрес на сайта (напр. memoryatelier.bg/sitemap.xml).
[ApiController]
public class SitemapController(AppDbContext db) : ControllerBase
{
    // TODO: потвърди реалния production домейн на фронтенда, ако е различен от memoryatelier.bg
    private const string SiteUrl = "https://memoryatelier.bg";

    [HttpGet("/sitemap.xml")]
    [OutputCache(PolicyName = "Catalog")]
    public async Task<IActionResult> GetSitemap()
    {
        var products = await db.Products
            .AsNoTracking()
            .Where(p => !p.IsHidden && (!p.Categories.Any() || p.Categories.Any(c => !c.IsHidden)))
            .Select(p => new { p.Id, p.Slug, p.CreatedAt })
            .ToListAsync();

        // Път без езиков префикс; всеки има българска (/path) и английска (/en/path) версия с взаимни hreflang връзки.
        var entries = new List<(string Path, DateTime LastMod, string ChangeFreq, string Priority)>
        {
            ("/", DateTime.UtcNow, "daily", "1.0"),
            ("/shop", DateTime.UtcNow, "daily", "0.9"),
            ("/about", DateTime.UtcNow, "monthly", "0.4"),
            ("/contact", DateTime.UtcNow, "monthly", "0.4"),
            ("/faq", DateTime.UtcNow, "monthly", "0.6"),
            ("/terms", DateTime.UtcNow, "yearly", "0.2"),
            ("/privacy", DateTime.UtcNow, "yearly", "0.2"),
            ("/sitemap", DateTime.UtcNow, "monthly", "0.2")
        };

        entries.AddRange(products.Select(p =>
            ($"/product/{p.Id}/{p.Slug}", p.CreatedAt, "weekly", "0.8")));

        var xml = new StringBuilder();
        xml.AppendLine("""<?xml version="1.0" encoding="UTF-8"?>""");
        xml.AppendLine("""<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">""");

        static string Enc(string v) => System.Net.WebUtility.HtmlEncode(v);

        foreach (var entry in entries)
        {
            var bg = $"{SiteUrl}{entry.Path}";
            var en = entry.Path == "/" ? $"{SiteUrl}/en" : $"{SiteUrl}/en{entry.Path}";

            foreach (var loc in new[] { bg, en })
            {
                xml.AppendLine("  <url>");
                xml.AppendLine($"    <loc>{Enc(loc)}</loc>");
                xml.AppendLine($"    <xhtml:link rel=\"alternate\" hreflang=\"bg\" href=\"{Enc(bg)}\" />");
                xml.AppendLine($"    <xhtml:link rel=\"alternate\" hreflang=\"en\" href=\"{Enc(en)}\" />");
                xml.AppendLine($"    <xhtml:link rel=\"alternate\" hreflang=\"x-default\" href=\"{Enc(bg)}\" />");
                xml.AppendLine($"    <lastmod>{entry.LastMod:yyyy-MM-dd}</lastmod>");
                xml.AppendLine($"    <changefreq>{entry.ChangeFreq}</changefreq>");
                xml.AppendLine($"    <priority>{entry.Priority}</priority>");
                xml.AppendLine("  </url>");
            }
        }

        xml.AppendLine("</urlset>");

        return Content(xml.ToString(), "application/xml", Encoding.UTF8);
    }
}
