# Five-minute examples

Each file asks WorldPulse's MCP server (`https://api.world-pulse.io/mcp`) for the top stories. The server is open and read-only; no key is needed.

| File | Run it with |
| --- | --- |
| `top_stories.py` | `python3 top_stories.py` (Python 3.8+, nothing to install) |
| `top-stories.mjs` | `node top-stories.mjs` (Node 18+, nothing to install) |

Add a two-letter country code (`NG`, `FR`) to get one country's stories. Change `top_stories` to any tool name from <https://world-pulse.io/developers#mcp> to ask something else; the tool's arguments go in the second argument.

Other ways in: the API description (<https://api.world-pulse.io/openapi.json>), the map feed (<https://world-pulse.io/developers#map-feed>) and the app setup steps (<https://world-pulse.io/ai>).
