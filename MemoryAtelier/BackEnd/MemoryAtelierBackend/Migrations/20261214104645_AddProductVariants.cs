using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace MemoryAtelierBackend.Migrations
{
    /// <inheritdoc />
    public partial class AddProductVariants : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "VariantGroup",
                table: "Products",
                type: "text",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "VariantLabel",
                table: "Products",
                type: "text",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "VariantLabelEn",
                table: "Products",
                type: "text",
                nullable: true);

            // Единствените три продукта с еднакви име и цена, при които разликата личи от каталога (цвят на кашпата,
            // описан в първия ред на описанието). Останалите дубликати се именуват или групират от администратора.
            migrationBuilder.Sql(@"
                UPDATE ""Products"" SET ""VariantGroup"" = 'christmas-wreath-candle', ""VariantLabel"" = 'Бяла кашпа', ""VariantLabelEn"" = 'White pot'
                WHERE ""Slug"" = 'handmade-christmas-scented-candle-christmas-wreath-3';
                UPDATE ""Products"" SET ""VariantGroup"" = 'christmas-wreath-candle', ""VariantLabel"" = 'Червена кашпа', ""VariantLabelEn"" = 'Red pot'
                WHERE ""Slug"" = 'handmade-christmas-scented-candle-christmas-wreath-2';
                UPDATE ""Products"" SET ""VariantGroup"" = 'christmas-wreath-candle', ""VariantLabel"" = 'Зелена кашпа', ""VariantLabelEn"" = 'Green pot'
                WHERE ""Slug"" = 'handmade-christmas-scented-candle-christmas-wreath';
            ");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "VariantGroup",
                table: "Products");

            migrationBuilder.DropColumn(
                name: "VariantLabel",
                table: "Products");

            migrationBuilder.DropColumn(
                name: "VariantLabelEn",
                table: "Products");
        }
    }
}
