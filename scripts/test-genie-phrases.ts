interface ParsedStreamResult {
  text: string;
  previewConfId?: string;
  orderId?: string;
  traces: Array<{ toolName: string; ok: boolean; errorCode?: string }>;
}

async function sendGenieTurn(
  baseUrl: string,
  token: string,
  sessionId: string,
  messages: Array<{ id: string; role: "user" | "assistant"; parts: Array<{ type: "text"; text: string }> }>
): Promise<ParsedStreamResult> {
  let raw = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(`${baseUrl}/api/genie/chat`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ id: sessionId, sessionId, messages }),
      });
      if (!res.ok) {
        throw new Error(`Genie chat failed (${res.status}): ${await res.text()}`);
      }
      const reader = res.body?.getReader();
      if (reader) {
        const dec = new TextDecoder();
        raw = "";
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          raw += dec.decode(value, { stream: true });
        }
        raw += dec.decode();
      } else {
        raw = await res.text();
      }
      break;
    } catch (err) {
      if (attempt === 1) throw err;
    }
  }
  let text = "";
  let previewConfId: string | undefined;
  let orderId: string | undefined;
  let traces: Array<{ toolName: string; ok: boolean; errorCode?: string }> = [];

  for (const line of raw.split("\n")) {
    if (!line.startsWith("data: ")) continue;
    const payloadStr = line.slice(6).trim();
    if (!payloadStr || payloadStr === "[DONE]") continue;
    try {
      const evt = JSON.parse(payloadStr) as {
        type?: string;
        delta?: string;
        data?: Record<string, unknown>;
      };
      if (evt.type === "text-delta" && typeof evt.delta === "string") {
        text += evt.delta;
      } else if (evt.type === "data-preview" && evt.data && typeof evt.data.confirmation_id === "string") {
        previewConfId = evt.data.confirmation_id;
      } else if (evt.type === "data-order" && evt.data && typeof evt.data.order_id === "string") {
        orderId = evt.data.order_id;
      } else if (evt.type === "data-trace" && Array.isArray(evt.data)) {
        traces = evt.data as Array<{ toolName: string; ok: boolean; errorCode?: string }>;
      }
    } catch {
      continue;
    }
  }

  return { text, previewConfId, orderId, traces };
}

async function main() {
  const baseUrl = process.argv[2] || "http://localhost:3000";

  const tokRes = await fetch(`${baseUrl}/api/eval/token`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
      budget: 1500,
    }),
  });
  const { token } = (await tokRes.json()) as { token: string };
  const sessionId = `phrase_test_${Date.now()}`;

  const messages: Array<{
    id: string;
    role: "user" | "assistant";
    parts: Array<{ type: "text"; text: string }>;
  }> = [];

  async function turn(userText: string) {
    messages.push({
      id: `u_${messages.length + 1}`,
      role: "user",
      parts: [{ type: "text", text: userText }],
    });
    const out = await sendGenieTurn(baseUrl, token, sessionId, messages);
    messages.push({
      id: `a_${messages.length + 1}`,
      role: "assistant",
      parts: [{ type: "text", text: out.text || "(action)" }],
    });
    console.log(`\nUSER: ${userText}`);
    console.log(`TRACES: ${out.traces.map((t) => `${t.toolName}:${t.ok ? "OK" : t.errorCode}`).join(", ")}`);
    console.log(`GENIE: ${out.text}`);
    if (out.previewConfId) console.log(`PREVIEW: ${out.previewConfId}`);
    if (out.orderId) console.log(`ORDER: ${out.orderId}`);
    return out;
  }

  await turn("add Kadai Paneer and Jeera Rice from Tadka Cafe 73");
  await turn("swap the paneer for something less spicy");
  await turn("make it two");
  await turn("remove the jeera rice");
  await turn("what's in my cart");
  await turn("yes");
  await turn("where is my order");
  await turn("cancel it");

  const session2 = `phrase_usual_${Date.now()}`;
  const msgs2: typeof messages = [
    { id: "u_usual", role: "user", parts: [{ type: "text", text: "my usual" }] },
  ];
  const usualOut = await sendGenieTurn(baseUrl, token, session2, msgs2);
  console.log(`\nUSER: my usual`);
  console.log(`TRACES: ${usualOut.traces.map((t) => `${t.toolName}:${t.ok ? "OK" : t.errorCode}`).join(", ")}`);
  console.log(`GENIE: ${usualOut.text}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
