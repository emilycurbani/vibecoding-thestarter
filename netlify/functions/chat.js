// Netlify Function que fala com a API da OpenAI.
// A chave NUNCA fica no código: é lida de process.env.OPENAI_API_KEY,
// configurada nas variáveis de ambiente do Netlify.

const MODEL = "gpt-5.4-mini";

exports.handler = async (event) => {
  // Esta função só aceita pedidos POST.
  if (event.httpMethod !== "POST") {
    return respond(405, { error: "Método não permitido. Use POST." });
  }

  // Sem chave configurada não há como chamar a API.
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    return respond(500, { error: "OPENAI_API_KEY não está configurada no ambiente." });
  }

  // Lê o "prompt" enviado pelo front-end.
  let prompt;
  try {
    prompt = JSON.parse(event.body || "{}").prompt;
  } catch (error) {
    return respond(400, { error: "Corpo do pedido inválido (JSON esperado)." });
  }

  if (!prompt || typeof prompt !== "string") {
    return respond(400, { error: "O campo 'prompt' é obrigatório." });
  }

  try {
    const response = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model: MODEL,
        messages: [
          {
            role: "system",
            content:
              "És um assistente que sugere tarefas curtas. Responde apenas com uma tarefa por linha, sem numeração nem texto extra."
          },
          { role: "user", content: prompt }
        ]
      })
    });

    const data = await response.json();

    // Repassa o erro da OpenAI com uma mensagem legível.
    if (!response.ok) {
      const message =
        data && data.error && data.error.message
          ? data.error.message
          : "A API da OpenAI devolveu um erro.";
      return respond(response.status, { error: message });
    }

    const text =
      (data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content) ||
      "";

    return respond(200, { text });
  } catch (error) {
    return respond(502, { error: "Não foi possível contactar a API da OpenAI." });
  }
};

// Helper para devolver sempre uma resposta JSON consistente.
function respond(statusCode, body) {
  return {
    statusCode,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  };
}
