#!/usr/bin/env python3
"""Top stories from WorldPulse's MCP server, in about 20 lines. Python 3.8+, no packages to install.

    python3 top_stories.py          # the top 5 stories of the last 12 hours
    python3 top_stories.py NG       # the same for one country (two-letter code)

The server is open and read-only: no key, no sign-in. It speaks JSON-RPC 2.0 over HTTP,
so one POST per question is enough. Counts are "WorldPulse Counts": how many outlets
carry the story (how it is counted: https://world-pulse.io/how-we-count).
"""
import json
import sys
import urllib.request

MCP = "https://api.world-pulse.io/mcp"


def call_tool(name, arguments):
    body = {"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": name, "arguments": arguments}}
    req = urllib.request.Request(
        MCP, data=json.dumps(body).encode(), headers={"Content-Type": "application/json"}, method="POST"
    )
    with urllib.request.urlopen(req, timeout=30) as res:
        answer = json.load(res)
    if "error" in answer:
        raise RuntimeError(answer["error"]["message"])
    result = answer["result"]
    if result.get("isError"):
        raise RuntimeError(result["content"][0]["text"])
    return result["structuredContent"]  # the same answer as data; result["content"][0]["text"] is it as text


args = {"limit": 5}
if len(sys.argv) > 1:
    args["country"] = sys.argv[1]

for story in call_tool("top_stories", args)["stories"]:
    state = "verified" if story["verified"] else "not verified yet"
    print(f'{story["title"]}\n  {story["outlets"]} outlets, {state} - {story["place"] or "no place"}\n  {story["url"]}\n')
