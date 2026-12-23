// Top stories from WorldPulse's MCP server. Node 18+ (built-in fetch), no packages to install.
//
//   node top-stories.mjs          # the top 5 stories of the last 12 hours
//   node top-stories.mjs NG       # the same for one country (two-letter code)
//
// Open and read-only: no key, no sign-in. One JSON-RPC 2.0 POST per question.
// How the outlet counts are made: https://world-pulse.io/how-we-count

const MCP = 'https://api.world-pulse.io/mcp'

async function callTool(name, args) {
  const res = await fetch(MCP, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
  })
  const answer = await res.json()
  if (answer.error) throw new Error(answer.error.message)
  if (answer.result.isError) throw new Error(answer.result.content[0].text)
  return answer.result.structuredContent // the same answer as text: answer.result.content[0].text
}

const args = { limit: 5 }
if (process.argv[2]) args.country = process.argv[2]

const { stories } = await callTool('top_stories', args)
for (const s of stories) {
  console.log(`${s.title}\n  ${s.outlets} outlets, ${s.verified ? 'verified' : 'not verified yet'} - ${s.place || 'no place'}\n  ${s.url}\n`)
}
