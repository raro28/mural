# Usage details

Edge cases of the editor beyond the basics in the [README](../README.md#using-it): unusable config files and the badges on monitors without an image of their own.

- If the file exists but cannot be read or is not a valid JSON object, Mural says so in a banner
  and changes nothing until it is fixed or removed. A 0-byte file counts as an empty config; a
  file with a UTF-8 BOM is refused like any other invalid JSON.
- A dimmed monitor with a badge has no image of its own for the edited style and shows what the
  reader falls back to: `Default` (this style's default), `From Light` / `From Dark` (this
  monitor's image in the other style), `Light default` / `Dark default`, or `Not set`.
