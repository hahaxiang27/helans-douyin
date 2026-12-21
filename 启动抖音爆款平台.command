#!/bin/zsh
cd "${0:A:h}" || exit 1
export PORT="${PORT:-8786}"
url="http://127.0.0.1:${PORT}/"
is_radar_ready(){
  curl --noproxy '*' --silent --fail --max-time 2 "$url" | grep -q 'Helans AI · AI 短视频获客带货爆款采集复刻平台'
}
if is_radar_ready; then
  open "$url"
  exit 0
fi
( for n in {1..30}; do
    sleep 0.3
    if is_radar_ready; then open "$url"; break; fi
  done ) &
exec python3 -u server.py
