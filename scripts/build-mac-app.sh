#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP_NAME="Antigravity Skills Control"
BUNDLE_ID="com.dgooding.antigravity-skills-control"
VERSION="$(node -p "require('${ROOT_DIR}/package.json').version")"
DIST_DIR="${ROOT_DIR}/dist"
APP_DIR="${DIST_DIR}/${APP_NAME}.app"
CONTENTS_DIR="${APP_DIR}/Contents"
MACOS_DIR="${CONTENTS_DIR}/MacOS"
RESOURCES_DIR="${CONTENTS_DIR}/Resources"
APP_SRC_DIR="${RESOURCES_DIR}/app"

INSTALL_FLAG="${1:-}"

echo "Building ${APP_NAME}.app (v${VERSION})..."
rm -rf "${APP_DIR}"
mkdir -p "${MACOS_DIR}" "${APP_SRC_DIR}"

# Copy standalone dashboard files into bundle
cp "${ROOT_DIR}/server.js" "${APP_SRC_DIR}/server.js"
cp "${ROOT_DIR}/package.json" "${APP_SRC_DIR}/package.json"
cp -R "${ROOT_DIR}/public" "${APP_SRC_DIR}/public"

# Generate high-res custom .icns icon using Python + sips + iconutil
ICONSET_DIR="$(mktemp -d)/AppIcon.iconset"
mkdir -p "${ICONSET_DIR}"
BASE_PNG="${ICONSET_DIR}/base_1024.png"

python3 - "${BASE_PNG}" <<'PYEOF'
import sys, struct, zlib, math

out_path = sys.argv[1]
W = H = 1024

def clamp(v, lo=0.0, hi=1.0):
    return lo if v < lo else hi if v > hi else v

def lerp(a, b, t):
    return a + (b - a) * t

def sd_rounded_box(px, py, bx, by, r):
    qx = abs(px) - bx + r
    qy = abs(py) - by + r
    return math.hypot(max(qx, 0.0), max(qy, 0.0)) + min(max(qx, qy), 0.0) - r

def sd_hexagon(px, py, r):
    k = (-0.866025404, 0.5, 0.577350269)
    px = abs(px)
    py = abs(py)
    dot = min(k[0] * px + k[1] * py, 0.0)
    px -= 2.0 * dot * k[0]
    py -= 2.0 * dot * k[1]
    px -= clamp(px, -k[2] * r, k[2] * r)
    py -= r
    return math.hypot(px, py) * (1.0 if py > 0 else -1.0)

rows = []
cx = cy = W / 2.0
for y in range(H):
    row = bytearray([0])  # filter byte 0
    ny = (y - cy) / (H / 2.0)
    for x in range(W):
        nx = (x - cx) / (W / 2.0)
        # macOS squircle-like rounded rect
        d_box = sd_rounded_box(nx, ny, 0.84, 0.84, 0.22)
        if d_box > 0.008:
            row.extend((0, 0, 0, 0))
            continue

        alpha_box = clamp((0.008 - d_box) / 0.012)
        # Background gradient: deep indigo (#4f46e5) -> violet (#7c3aed) -> slate (#1e1b4b)
        t = clamp((nx + ny + 1.6) / 3.2)
        bg_r = lerp(99, 139, t) * (1 - 0.35 * max(0, ny))
        bg_g = lerp(102, 92, t) * (1 - 0.35 * max(0, ny))
        bg_b = lerp(241, 246, t) * (1 - 0.20 * max(0, ny))

        # Subtle top glow
        glow = math.exp(-((nx) ** 2 + (ny + 0.45) ** 2) * 2.4) * 0.22
        r = clamp(bg_r / 255.0 + glow)
        g = clamp(bg_g / 255.0 + glow)
        b = clamp(bg_b / 255.0 + glow)

        # Outer hexagon ring (white)
        d_hex = sd_hexagon(ny, nx, 0.44)  # rotated flat-top -> pointy-top
        ring = abs(d_hex) - 0.036
        if ring < 0.01:
            a = clamp((0.01 - ring) / 0.014)
            r = lerp(r, 1.0, a * 0.95)
            g = lerp(g, 1.0, a * 0.95)
            b = lerp(b, 1.0, a * 0.95)

        # Inner translucent hexagon fill
        d_inner = sd_hexagon(ny, nx, 0.24)
        if d_inner < 0.01:
            a = clamp((0.01 - d_inner) / 0.014)
            r = lerp(r, 1.0, a * 0.28)
            g = lerp(g, 1.0, a * 0.28)
            b = lerp(b, 1.0, a * 0.28)

        # Center bright dot
        d_dot = math.hypot(nx, ny) - 0.095
        if d_dot < 0.01:
            a = clamp((0.01 - d_dot) / 0.014)
            r = lerp(r, 1.0, a)
            g = lerp(g, 1.0, a)
            b = lerp(b, 1.0, a)

        # Subtle green status accent dot in bottom-right of hex
        d_badge = math.hypot(nx - 0.33, ny - 0.33) - 0.11
        if d_badge < 0.01:
            a = clamp((0.01 - d_badge) / 0.014)
            r = lerp(r, 16 / 255.0, a)
            g = lerp(g, 185 / 255.0, a)
            b = lerp(b, 129 / 255.0, a)

        row.extend((int(r * 255), int(g * 255), int(b * 255), int(alpha_box * 255)))
    rows.append(bytes(row))

def chunk(ctype, data):
    return struct.pack('>I', len(data)) + ctype + data + struct.pack('>I', zlib.crc32(ctype + data) & 0xffffffff)

raw = b''.join(rows)
ihdr = struct.pack('>IIBBBBB', W, H, 8, 6, 0, 0, 0)
png = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', ihdr) + chunk(b'IDAT', zlib.compress(raw, 6)) + chunk(b'IEND', b'')
with open(out_path, 'wb') as f:
    f.write(png)
PYEOF

for size in 16 32 128 256 512; do
  sips -z $size $size "${BASE_PNG}" --out "${ICONSET_DIR}/icon_${size}x${size}.png" >/dev/null
  dbl=$((size * 2))
  sips -z $dbl $dbl "${BASE_PNG}" --out "${ICONSET_DIR}/icon_${size}x${size}@2x.png" >/dev/null
done
rm -f "${BASE_PNG}"
iconutil -c icns "${ICONSET_DIR}" -o "${RESOURCES_DIR}/AppIcon.icns"
rm -rf "$(dirname "${ICONSET_DIR}")"

# Write Info.plist
cat > "${CONTENTS_DIR}/Info.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key>
  <string>${APP_NAME}</string>
  <key>CFBundleDisplayName</key>
  <string>${APP_NAME}</string>
  <key>CFBundleIdentifier</key>
  <string>${BUNDLE_ID}</string>
  <key>CFBundleVersion</key>
  <string>${VERSION}</string>
  <key>CFBundleShortVersionString</key>
  <string>${VERSION}</string>
  <key>CFBundleExecutable</key>
  <string>AntigravitySkillsControl</string>
  <key>CFBundleIconFile</key>
  <string>AppIcon</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>LSMinimumSystemVersion</key>
  <string>12.0</string>
  <key>NSHighResolutionCapable</key>
  <true/>
</dict>
</plist>
EOF

# Write standalone macOS launcher executable
cat > "${MACOS_DIR}/AntigravitySkillsControl" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail

PORT="${PORT:-4321}"
URL="http://127.0.0.1:${PORT}"
LOG_DIR="${HOME}/Library/Logs"
LOG_FILE="${LOG_DIR}/AntigravitySkillsControl.log"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_SRC="${SCRIPT_DIR}/../Resources/app"

mkdir -p "${LOG_DIR}"

find_node() {
  for candidate in \
    "$(command -v node 2>/dev/null || true)" \
    "/opt/homebrew/bin/node" \
    "/usr/local/bin/node" \
    "${HOME}/.volta/bin/node" \
    "${HOME}/.asdf/shims/node"
  do
    if [[ -n "${candidate}" && -x "${candidate}" ]]; then
      echo "${candidate}"
      return 0
    fi
  done
  # Check nvm versions
  if [[ -d "${HOME}/.nvm/versions/node" ]]; then
    local nvm_node
    nvm_node="$(ls -1d "${HOME}/.nvm/versions/node/"*/bin/node 2>/dev/null | sort -V | tail -n 1 || true)"
    if [[ -n "${nvm_node}" && -x "${nvm_node}" ]]; then
      echo "${nvm_node}"
      return 0
    fi
  fi
  return 1
}

open_dashboard() {
  # Prefer native app-window mode if a Chromium browser is installed
  for browser in \
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
    "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser" \
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"
  do
    if [[ -x "${browser}" ]]; then
      nohup "${browser}" --app="${URL}" --window-size=1280,860 >/dev/null 2>&1 &
      return 0
    fi
  done
  open "${URL}"
}

# If already running, just open the window
if curl -fsS "${URL}/api/health" >/dev/null 2>&1; then
  open_dashboard
  exit 0
fi

NODE_BIN="$(find_node || true)"
if [[ -z "${NODE_BIN}" ]]; then
  osascript -e 'display alert "Node.js Required" message "Antigravity Skills Control requires Node.js 18+ to run. Install it from https://nodejs.org or via Homebrew (brew install node)." as critical'
  exit 1
fi

# Start bundled server in background
PORT="${PORT}" nohup "${NODE_BIN}" "${APP_SRC}/server.js" >>"${LOG_FILE}" 2>&1 &

# Wait up to 5 seconds for server health check
for _ in $(seq 1 50); do
  if curl -fsS "${URL}/api/health" >/dev/null 2>&1; then
    open_dashboard
    exit 0
  fi
  sleep 0.1
done

osascript -e "display alert \"Failed to Start\" message \"Could not start Antigravity Skills Control on ${URL}. See ${LOG_FILE} for details.\" as critical"
exit 1
EOF

chmod +x "${MACOS_DIR}/AntigravitySkillsControl"
echo "✓ Built ${APP_DIR}"

if [[ "${INSTALL_FLAG}" == "--install" ]]; then
  mkdir -p "${HOME}/Applications"
  rm -rf "${HOME}/Applications/${APP_NAME}.app"
  cp -R "${APP_DIR}" "${HOME}/Applications/${APP_NAME}.app"
  echo "✓ Installed to ${HOME}/Applications/${APP_NAME}.app"
fi
