"""Create the fictional dealer evidence used in the classroom demo."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

out = Path(__file__).resolve().parent.parent / "public" / "sample.png"
img = Image.new("RGB", (720, 420), "#dce8ea")
draw = ImageDraw.Draw(img)
font = ImageFont.load_default(size=25)
draw.rounded_rectangle((66, 65, 654, 343), radius=36, fill="#81a3ac", outline="#254b57", width=6)
draw.line(((169, 69), (155, 170), (158, 254), (190, 336)), fill="#365963", width=5)
draw.line(((547, 69), (562, 165), (558, 264), (520, 337)), fill="#365963", width=5)
draw.rounded_rectangle((457, 107, 524, 128), radius=10, fill="#aac8d0", outline="#38535d", width=3)
clean = img.copy()
draw.line(((250, 225), (322, 204), (377, 210), (445, 183)), fill="#eaf1f1", width=7)
draw.line(((250, 226), (322, 206), (377, 212), (445, 185)), fill="#5d3b37", width=3)
draw.text((66, 364), "FICTIONAL EVIDENCE / LEFT FRONT DOOR", fill="#183944", font=font)
ImageDraw.Draw(clean).text((66, 364), 'FICTIONAL EVIDENCE / LEFT FRONT DOOR', fill='#183944', font=font)
clean.save(out.with_name('baseline.png'), optimize=True)
img.save(out, optimize=True)

