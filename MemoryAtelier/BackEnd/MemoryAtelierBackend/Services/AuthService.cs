using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;
using MemoryAtelierBackend.Data;
using MemoryAtelierBackend.DTOs;
using MemoryAtelierBackend.Models;

namespace MemoryAtelierBackend.Services;

public class AuthService(AppDbContext db, IConfiguration config, EmailService emailService, ILogger<AuthService> logger)
{
    private readonly string _jwtKey = config["Jwt:Key"] ?? "MemoryAtelierSuperSecretKey2024!";
    private readonly string _frontendBaseUrl = config["Frontend:BaseUrl"] ?? "http://localhost:4200";
    private const string AdminEmail = "memoryatelier25@gmail.com";

    public async Task<(AuthResponseDto? Result, string? Error)> RegisterAsync(RegisterDto dto)
    {
        // Не позволявай регистрация с admin email
        if (dto.Email.ToLower() == AdminEmail.ToLower())
            return (null, "This email is not allowed for registration.");

        if (await db.Users.AnyAsync(u => u.Email == dto.Email))
            return (null, "Email already in use.");

        if (!IsValidVerificationToken(dto.VerificationToken, dto.Email))
            return (null, "Email verification expired. Please request a new code.");

        // Позволи само един Admin
        if (await db.Users.AnyAsync(u => u.Role == "Admin"))
        {
            // Admin вече съществува — нов потребител е винаги Client
        }

        var user = new User
        {
            Id = Guid.NewGuid(),
            Name = dto.Name,
            Email = dto.Email,
            PasswordHash = BCrypt.Net.BCrypt.HashPassword(dto.Password),
            Role = "Client",
            PhoneNumber = dto.PhoneNumber,
            BirthDate = dto.BirthDate.HasValue
    ? DateTime.SpecifyKind(dto.BirthDate.Value, DateTimeKind.Utc)
    : null,
            CreatedAt = DateTime.UtcNow,
            LastLoginAt = DateTime.UtcNow
        };

        db.Users.Add(user);
        await db.SaveChangesAsync();
        return (new AuthResponseDto(GenerateToken(user), user.Role, user.Name, user.Id, user.PhoneNumber), null);

    }

    public async Task<(AuthResponseDto? Result, bool CodeRequired, string? Error)> LoginAsync(LoginDto dto)
    {
        var user = await db.Users.FirstOrDefaultAsync(u => u.Email == dto.Email);
        if (user == null || !BCrypt.Net.BCrypt.Verify(dto.Password, user.PasswordHash))
            return (null, false, "Invalid email or password.");

        // The password is correct. If the account has not signed in for a long time, also ask for an email code.
        var lastLogin = user.LastLoginAt ?? user.CreatedAt;
        if (DateTime.UtcNow - lastLogin > StaleLoginAfter)
        {
            if (string.IsNullOrWhiteSpace(dto.Code))
            {
                var sendError = await IssueCodeAsync(user.Email, LoginPurpose, user.Name);
                // A cooldown error just means a code was sent a moment ago: still ask the user to enter it.
                return sendError == null || sendError == CooldownMessage
                    ? (null, true, null)
                    : (null, false, sendError);
            }

            var codeError = await ConsumeCodeAsync(user.Email, LoginPurpose, dto.Code);
            if (codeError != null)
                return (null, false, codeError);
        }

        user.LastLoginAt = DateTime.UtcNow;
        await db.SaveChangesAsync();
        return (new AuthResponseDto(GenerateToken(user), user.Role, user.Name, user.Id, user.PhoneNumber), false, null);
    }

    private const string SignupPurpose = "signup";
    private const string LoginPurpose = "login";
    private const string CooldownMessage = "Please wait a minute before requesting a new code.";
    private static readonly TimeSpan StaleLoginAfter = TimeSpan.FromDays(30);
    private static readonly TimeSpan CodeLifetime = TimeSpan.FromMinutes(10);
    private static readonly TimeSpan ResendCooldown = TimeSpan.FromSeconds(60);
    private const int MaxCodeAttempts = 5;

    public async Task<string?> SendSignupCodeAsync(string email)
    {
        var normalized = email.Trim().ToLowerInvariant();
        if (normalized == AdminEmail.ToLowerInvariant())
            return "This email is not allowed for registration.";
        if (await db.Users.AnyAsync(u => u.Email.ToLower() == normalized))
            return "Email already in use.";

        return await IssueCodeAsync(normalized, SignupPurpose, null);
    }

    public async Task<(string? Token, string? Error)> VerifySignupCodeAsync(string email, string code)
    {
        var normalized = email.Trim().ToLowerInvariant();
        var error = await ConsumeCodeAsync(normalized, SignupPurpose, code);
        return error != null ? (null, error) : (CreateVerificationToken(normalized), null);
    }

    private async Task<string?> IssueCodeAsync(string email, string purpose, string? name)
    {
        var normalized = email.Trim().ToLowerInvariant();
        var now = DateTime.UtcNow;

        var recent = await db.EmailVerificationCodes
            .Where(c => c.Email == normalized && c.Purpose == purpose && c.CreatedAt > now - ResendCooldown)
            .AnyAsync();
        if (recent) return CooldownMessage;

        var code = RandomNumberGenerator.GetInt32(0, 1_000_000).ToString("D6");

        // Only the newest code stays valid.
        var older = await db.EmailVerificationCodes
            .Where(c => c.Email == normalized && c.Purpose == purpose && !c.Used)
            .ToListAsync();
        foreach (var o in older) o.Used = true;

        db.EmailVerificationCodes.Add(new EmailVerificationCode
        {
            Id = Guid.NewGuid(),
            Email = normalized,
            Purpose = purpose,
            CodeHash = HashCode(normalized, purpose, code),
            ExpiresAt = now + CodeLifetime,
            CreatedAt = now
        });
        await db.SaveChangesAsync();

        try
        {
            await emailService.SendVerificationCodeAsync(name, normalized, code, purpose == SignupPurpose);
        }
        catch (Exception ex)
        {
            logger.LogError(ex, "Failed to send verification code to {Email}.", normalized);
            return "We could not send the code. Please try again.";
        }
        return null;
    }

    private async Task<string?> ConsumeCodeAsync(string email, string purpose, string code)
    {
        var normalized = email.Trim().ToLowerInvariant();
        var entry = await db.EmailVerificationCodes
            .Where(c => c.Email == normalized && c.Purpose == purpose && !c.Used)
            .OrderByDescending(c => c.CreatedAt)
            .FirstOrDefaultAsync();

        if (entry == null || entry.ExpiresAt < DateTime.UtcNow)
            return "The code is invalid or has expired.";

        if (entry.Attempts >= MaxCodeAttempts)
        {
            entry.Used = true;
            await db.SaveChangesAsync();
            return "Too many wrong attempts. Please request a new code.";
        }

        var expected = Encoding.UTF8.GetBytes(entry.CodeHash);
        var actual = Encoding.UTF8.GetBytes(HashCode(normalized, purpose, code.Trim()));
        if (!CryptographicOperations.FixedTimeEquals(expected, actual))
        {
            entry.Attempts++;
            await db.SaveChangesAsync();
            return "The code is invalid or has expired.";
        }

        entry.Used = true;
        await db.SaveChangesAsync();
        return null;
    }

    private string HashCode(string email, string purpose, string code)
    {
        using var hmac = new HMACSHA256(Encoding.UTF8.GetBytes(_jwtKey));
        return Convert.ToHexString(hmac.ComputeHash(Encoding.UTF8.GetBytes($"{purpose}:{email}:{code}")));
    }

    private string CreateVerificationToken(string email)
    {
        var key = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(_jwtKey));
        var token = new JwtSecurityToken(
            claims: new[] { new Claim("purpose", "signup-verified"), new Claim("verified_email", email) },
            expires: DateTime.UtcNow.AddMinutes(30),
            signingCredentials: new SigningCredentials(key, SecurityAlgorithms.HmacSha256));
        return new JwtSecurityTokenHandler().WriteToken(token);
    }

    private bool IsValidVerificationToken(string? token, string email)
    {
        if (string.IsNullOrWhiteSpace(token)) return false;
        try
        {
            var principal = new JwtSecurityTokenHandler().ValidateToken(token, new TokenValidationParameters
            {
                IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(_jwtKey)),
                ValidateIssuer = false,
                ValidateAudience = false,
                ValidateLifetime = true,
                ClockSkew = TimeSpan.FromMinutes(1)
            }, out _);
            return principal.FindFirst("purpose")?.Value == "signup-verified"
                && string.Equals(principal.FindFirst("verified_email")?.Value, email.Trim(), StringComparison.OrdinalIgnoreCase);
        }
        catch
        {
            return false;
        }
    }

    public async Task<UserProfileDto?> GetProfileAsync(Guid userId)
    {
        var user = await db.Users.FindAsync(userId);
        return user == null ? null : ToProfileDto(user);
    }

    public async Task<(UserProfileDto? Result, string? Error)> UpdateProfileAsync(Guid userId, UpdateProfileDto dto)
    {
        var user = await db.Users.FindAsync(userId);
        if (user == null) return (null, "User not found.");

        if (string.IsNullOrWhiteSpace(dto.Name))
            return (null, "Name is required.");

        user.Name = dto.Name.Trim();
        user.PhoneNumber = dto.PhoneNumber;
        user.City = dto.City;
        user.Address = dto.Address;
        user.PostCode = dto.PostCode;

        await db.SaveChangesAsync();
        return (ToProfileDto(user), null);
    }

    public async Task<string?> ChangePasswordAsync(Guid userId, ChangePasswordDto dto)
    {
        var user = await db.Users.FindAsync(userId);
        if (user == null) return "User not found.";

        if (!BCrypt.Net.BCrypt.Verify(dto.CurrentPassword, user.PasswordHash))
            return "Current password is incorrect.";

        if (dto.NewPassword.Length < 6)
            return "Password must be at least 6 characters.";

        user.PasswordHash = BCrypt.Net.BCrypt.HashPassword(dto.NewPassword);
        await db.SaveChangesAsync();

        try
        {
            await emailService.SendPasswordChangedAsync(user.Name, user.Email);
        }
        catch (Exception ex)
        {
            logger.LogError(ex, "Failed to send password changed notification email to {Email}.", user.Email);
        }

        return null;
    }

    // Винаги успешен резултат навън, независимо дали имейлът съществува — не издаваме кои имейли са регистрирани.
    public async Task ForgotPasswordAsync(string email)
    {
        var user = await db.Users.FirstOrDefaultAsync(u => u.Email == email);
        if (user == null) return;

        var token = GenerateResetToken();
        db.PasswordResetTokens.Add(new PasswordResetToken
        {
            Id = Guid.NewGuid(),
            UserId = user.Id,
            Token = token,
            ExpiresAt = DateTime.UtcNow.AddHours(1),
            Used = false,
            CreatedAt = DateTime.UtcNow
        });
        await db.SaveChangesAsync();

        var resetLink = $"{_frontendBaseUrl.TrimEnd('/')}/reset-password?token={token}";

        try
        {
            await emailService.SendPasswordResetAsync(user.Name, user.Email, resetLink);
        }
        catch (Exception ex)
        {
            logger.LogError(ex, "Failed to send password reset email to {Email}.", user.Email);
        }
    }

    public async Task<string?> ResetPasswordAsync(ResetPasswordDto dto)
    {
        if (dto.NewPassword.Length < 6)
            return "Password must be at least 6 characters.";

        var resetToken = await db.PasswordResetTokens.FirstOrDefaultAsync(t => t.Token == dto.Token);
        if (resetToken == null || resetToken.Used || resetToken.ExpiresAt < DateTime.UtcNow)
            return "This reset link is invalid or has expired.";

        var user = await db.Users.FindAsync(resetToken.UserId);
        if (user == null) return "User not found.";

        user.PasswordHash = BCrypt.Net.BCrypt.HashPassword(dto.NewPassword);
        resetToken.Used = true;
        await db.SaveChangesAsync();

        try
        {
            await emailService.SendPasswordChangedAsync(user.Name, user.Email);
        }
        catch (Exception ex)
        {
            logger.LogError(ex, "Failed to send password changed notification email to {Email}.", user.Email);
        }

        return null;
    }

    private static string GenerateResetToken()
    {
        var bytes = RandomNumberGenerator.GetBytes(32);
        return Convert.ToBase64String(bytes).Replace("+", "-").Replace("/", "_").Replace("=", "");
    }

    private static UserProfileDto ToProfileDto(User user) =>
        new(user.Id, user.Name, user.Email, user.PhoneNumber, user.City, user.Address, user.PostCode);

    private string GenerateToken(User user)
    {
        var claims = new[]
        {
            new Claim(ClaimTypes.NameIdentifier, user.Id.ToString()),
            new Claim(ClaimTypes.Email, user.Email),
            new Claim(ClaimTypes.Role, user.Role),
            new Claim(ClaimTypes.Name, user.Name)
        };

        var key = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(_jwtKey));
        var creds = new SigningCredentials(key, SecurityAlgorithms.HmacSha256);

        var token = new JwtSecurityToken(
            claims: claims,
            expires: DateTime.UtcNow.AddDays(7),
            signingCredentials: creds
        );

        return new JwtSecurityTokenHandler().WriteToken(token);
    }
}