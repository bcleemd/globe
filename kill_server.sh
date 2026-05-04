#!/usr/bin/env bash
# kill_server.sh
# Terminates the HTTP server instance started by start_server.sh (python3 -m http.server 8090).

PORT=8090
# Find the PID of the process listening on the specified port.
PID=$(lsof -ti tcp:${PORT} -sTCP:LISTEN)

if [[ -z "$PID" ]]; then
  echo "No process listening on port $PORT."
  exit 0
fi

echo "Killing process $PID listening on port $PORT."
kill "$PID"
# Give the process a moment to exit gracefully.
sleep 1
# If it's still alive, force kill.
if kill -0 "$PID" 2>/dev/null; then
  echo "Process still running, force killing."
  kill -9 "$PID"
fi

echo "HTTP server stopped."
