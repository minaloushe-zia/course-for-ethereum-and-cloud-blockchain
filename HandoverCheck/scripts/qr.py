"""Render a QR code locally. The URL is the only encoded value."""
import sys

from reportlab.graphics import renderSVG
from reportlab.graphics.shapes import Drawing
from reportlab.graphics.barcode.qr import QrCodeWidget

url = sys.stdin.read().strip()
if not url.startswith(("http://", "https://")) or len(url) > 650:
    raise SystemExit("Expected a verification URL")
qr = QrCodeWidget(url, barLevel="M", barWidth=230, barHeight=230, barBorder=4)
drawing = Drawing(230, 230)
drawing.add(qr)
sys.stdout.buffer.write(renderSVG.drawToString(drawing).encode("utf-8"))
