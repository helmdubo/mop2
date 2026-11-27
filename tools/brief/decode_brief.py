"""Decode a Claude Docs markdown export of the brief into the repository copy.

Usage: python -I decode_brief.py <export file> <destination> <YYYY-MM-DD>
The byline (date chip and author mention) is replaced by a note, so no personal
name lands in the repository.
"""
import base64
import json
import re
import sys

src, dst, day = sys.argv[1], sys.argv[2], sys.argv[3]
raw = open(src, encoding="utf-8").read()
if raw.lstrip().startswith("["):
    # The client may save the result as a list of text parts (a notice, then the result itself).
    parts = [part.get("text", "") for part in json.loads(raw)]
    raw = next(text for text in parts if text.lstrip().startswith("{"))
obj = json.loads(raw[raw.index("{"):])
data = obj.get("data", obj)
md = base64.b64decode(data["bytes_b64"]).decode("utf-8")
rev = obj.get("rev") or data.get("rev")

note = (
    "> Копия брифа на %s (редакция %s). Оригинал Founder правит здесь: "
    "https://claude.ai/artifact/QqmcMu7aEUqVVp881E9bQM. Если оригинал изменился, эту копию нужно "
    "выгрузить заново, а не править вручную. Схема пути инвойса в копию не попала: она есть только "
    "в оригинале." % (day, rev)
)
byline = re.compile(r"^[A-Z][a-z]{2} \d{1,2}, \d{4} · @\S+$", re.M)
found = byline.findall(md)
if len(found) != 1:
    print("BYLINE NOT FOUND OR AMBIGUOUS:", len(found))
    sys.exit(1)
md = byline.sub(lambda _: note, md, count=1)
with open(dst, "w", encoding="utf-8", newline="\n") as handle:
    handle.write(md)
print("rev", rev, "lines", len(md.splitlines()))
