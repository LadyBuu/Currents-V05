# Bulk Importer

**Page:** `BulkImporter.html`
**Logic:** `js/data/bulk-importer.js`, `js/data/spreadsheet-reader.js`

Adds characters from a CSV or XLSX file (first sheet, up to 2000 rows, header row required).

| Column | Rules |
| --- | --- |
| Name | Required |
| Birth year | Required, whole number, not after the current year |
| Surname, Notes | Optional text |
| Gender | male / female / unknown (or m / f) |
| Death year | Optional; marks the character as deceased |
| Birthplace, Culture | Must match exactly one existing record by name |

Columns are matched automatically and can be changed before importing. Rows with problems are skipped and explained. Rows with the same name, surname and birth year as an existing character (or an earlier row) are skipped unless the user opts in. The import is additive and atomic (`bulkCreateCharacters`): all accepted rows are saved, or none. It does not create family links, relationships or households.
