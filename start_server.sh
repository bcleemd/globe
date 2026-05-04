#!/usr/bin/env bash
# start_server.sh
# Starts a localhost-only HTTP server on port 8090 with error handling.

PORT=8090
HOST=127.0.0.1
URL="http://${HOST}:${PORT}"
# Check if the port is already in use.
if lsof -ti tcp:${PORT} -sTCP:LISTEN > /dev/null; then
  echo "Error: Port $PORT is already in use."
  exit 1
fi

# Start the server in the background.
python3 -m http.server "$PORT" --bind "$HOST" &
SERVER_PID=$!

echo "Server started at $URL (PID $SERVER_PID)."

# Open the default web browser to the server URL.
if command -v open > /dev/null; then
  open "$URL"
elif command -v xdg-open > /dev/null; then
  xdg-open "$URL"
fi

# Ensure the server is terminated on script exit.
trap "kill $SERVER_PID 2>/dev/null" EXIT

# Wait for the server process to finish.
wait $SERVER_PID

echo "HTTP server stopped."
