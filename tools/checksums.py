"""Write SHA256SUMS for the two distribution files."""
from hashlib import file_digest
from pathlib import Path

out = Path("dist")
lines = []
for name in ["Folio-Windows-x64-Setup.exe", "Folio-Mac-Universal.zip"]:
    with (out / name).open("rb") as handle:
        lines.append(file_digest(handle, "sha256").hexdigest() + "  " + name)
text = "\n".join(lines) + "\n"
print(text)
(out / "SHA256SUMS.txt").write_text(text, encoding="ascii", newline="\n")

