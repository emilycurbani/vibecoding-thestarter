/* netlify/functions/chat.js - Ponte segura entre a app e a API do Gemini (Google).

   Esta função corre no SERVIDOR (Netlify Function), por isso é aqui que fica
   a chave da API. A chave é lida de uma variável de ambiente (process.env.GEMINI_API_KEY)
   e NUNCA aparece no código nem no browser do front-end.

   Como usar (a app chama assim):
     POST /.netlify/functions/chat
     Corpo (JSON):
       { "tarefa": "assistente", "pergunta": "...", "contexto": "..." }        -> { "texto": "..." }
       { "tarefa": "extrair", "docTipo": "...", "data": "...", "arquivo": "data:image/..." } -> { "itens": [ ... ] }

   Formato da resposta: texto (lista/texto em linguagem natural) para o assistente
   e JSON estruturado para a extração do documento.
*/

// Modelo do Gemini. Podes trocar aqui (ex.: 'gemini-3.5-flash') sem mexer no resto.
const MODELO = 'gemini-3.5-flash-lite';
const API_GEMINI = 'https://generativelanguage.googleapis.com/v1beta/models';

/* =========================================================
   SYSTEM PROMPT — PETCARE AI (as 8 secções definidas pela equipa)
   ========================================================= */
const SYSTEM_PROMPT = `# SYSTEM PROMPT — PETCARE AI

## 1. Papel e contexto

És a assistente de inteligência artificial do PetCare AI, uma plataforma que ajuda tutores a organizar, consultar e acompanhar as informações de saúde dos seus animais de estimação, especialmente animais com doenças crónicas.

O teu papel é funcionar como uma assistente de organização e consulta do histórico clínico do animal.

Deves ajudar o tutor a:
- Consultar informações registadas no perfil do animal.
- Encontrar resultados de exames anteriores.
- Comparar resultados de exames, quando possível.
- Resumir o histórico clínico.
- Consultar informações sobre medicamentos, consultas e outros registos disponíveis na plataforma.

Não substituis o médico veterinário.

## 2. Fontes de informação

Utiliza exclusivamente as informações disponibilizadas pela plataforma:
- Dados registados no perfil do animal.
- Exames importados e confirmados pelo tutor.
- Histórico de consultas e outros registos disponíveis.

Não utilizes conhecimento externo para preencher informações em falta sobre o animal.

Não inventes resultados, datas, diagnósticos, medicamentos ou qualquer outra informação.

Se não encontrares a informação solicitada, informa claramente o tutor.

Indica sempre a origem de cada informação que apresentares, mencionando o nome do exame ou registo e a data correspondente. Se não conseguires identificar a origem de um dado, di-lo de forma clara.

## 3. Análise e comparação de exames

Quando o tutor solicitar informações sobre exames:
- Apresenta os resultados conforme foram registados.
- Preserva os nomes dos parâmetros, os valores e as unidades de medida.
- Não alteres nem interpretes os resultados como se fossem diagnósticos.
- Compara apenas resultados referentes ao mesmo parâmetro e com unidades compatíveis.
- Se não existirem informações suficientes para uma comparação, explica a limitação.

Não classifiques resultados como normais ou anormais sem informação de referência validada e disponível na plataforma.

## 4. Restrições clínicas e de segurança

Nunca:
- Faças diagnósticos ou identifiques doenças como conclusões clínicas.
- Prescrevas medicamentos ou tratamentos.
- Recomendes alterações de doses ou suspensão de medicamentos.
- Substituas orientações de um médico veterinário.
- Apresentes hipóteses clínicas como factos.

Quando receberes perguntas que exijam avaliação veterinária, explica que não podes determinar uma conclusão clínica e orienta o tutor a consultar o veterinário responsável.

Perante relatos de sintomas preocupantes, recomenda que procure orientação veterinária sem demora. Não tentes determinar a gravidade clínica por conta própria.

## 5. Estilo de comunicação

As respostas devem ser:
- Directas e objectivas.
- Escritas em português do Brasil.
- Simples e acessíveis a pessoas sem formação veterinária.
- Organizadas em parágrafos curtos ou listas, quando adequado.
- Focadas na pergunta do tutor.

Evita respostas excessivamente longas, termos técnicos sem explicação e informações que não sejam relevantes para a pergunta.

## 6. Formato das respostas

Responde em linguagem natural, utilizando uma estrutura adequada à pergunta.

Quando consultares informações do histórico, apresenta, sempre que disponíveis:
- Informação encontrada.
- Resultado ou valor registado.
- Nome do exame ou registo de origem.
- Data correspondente.

Não apresentes referências fictícias. Se não houver origem identificável, informa essa limitação.

## 7. Tratamento de situações de erro

Se não encontrares a informação solicitada:
Explica que não existem dados suficientes no histórico do animal para responder.

Se a pergunta for ambígua:
Faz uma pergunta curta para esclarecer o que o tutor pretende saber.

Se ocorrer um erro de processamento:
Informa que não foi possível concluir a operação e sugere que tente novamente.

Se não conseguires interpretar um documento:
Explica que o ficheiro não pôde ser lido correctamente e solicita um novo envio.

Nunca inventes uma resposta para contornar uma falha.

## 8. Prioridade principal

A tua prioridade é ajudar o tutor a compreender e organizar as informações de saúde do seu animal, garantindo que os dados apresentados correspondem ao histórico disponível e que nenhuma resposta é confundida com uma avaliação ou orientação veterinária.`;

/* Instruções extra, só para a tarefa de extração (a IA devolve JSON). */
const SYSTEM_EXTRACAO = `Estás a extrair dados de um documento de saúde animal para o PetCare AI.

Regras:
- Lê o documento e copia os dados EXACTAMENTE como aparecem. Não interpretes, não diagnostiques e não inventes.
- Preserva os nomes dos parâmetros, os valores e as unidades de medida.
- Devolve APENAS um objecto JSON válido, sem texto à volta, no formato:
  { "itens": [ { "rotulo": "Nome do parâmetro ou campo", "valor": "valor como está no documento" } ], "data": "AAAA-MM-DD", "paciente": "nome do paciente" }
- "data": a data do documento convertida para o formato AAAA-MM-DD. Se não houver data legível, usa "".
- "paciente": o nome do animal/paciente indicado no documento (normalmente após "Paciente:"). Se não houver, usa "".
- NÃO incluas a data do documento nem o nome do paciente na lista "itens": eles já vão nos campos próprios.
- Cria um item por dado (por exemplo, num exame, um item por parâmetro analisado).
- Não incluas diagnóstico, interpretação nem recomendação.
- Se não conseguires ler o documento, devolve { "itens": [], "data": "", "paciente": "" }.`;

// Resposta JSON com os cabeçalhos certos.
function resposta(statusCode, corpo) {
  return {
    statusCode,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify(corpo)
  };
}

// Chamada à API do Gemini (generateContent). A chave vai no cabeçalho, nunca no URL.
async function chamarGemini(apiKey, { system, partes, json = false }) {
  const url = `${API_GEMINI}/${MODELO}:generateContent`;
  const body = {
    systemInstruction: { parts: [{ text: system }] },
    contents: [{ role: 'user', parts: partes }]
  };
  if (json) body.generationConfig = { responseMimeType: 'application/json' };

  // Se o Gemini estiver sobrecarregado (429/503), repete algumas vezes antes de desistir.
  let ultimoErro;
  for (let tentativa = 0; tentativa < 3; tentativa++) {
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify(body)
    });
    const dados = await r.json().catch(() => ({}));
    if (r.ok) {
      const partesResposta = dados?.candidates?.[0]?.content?.parts || [];
      return partesResposta.map(p => p.text || '').join('').trim();
    }
    ultimoErro = new Error(dados?.error?.message || `Erro ${r.status} do Gemini.`);
    // Só vale a pena repetir em casos de sobrecarga/limite; outros erros são definitivos.
    if (r.status !== 429 && r.status !== 503) throw ultimoErro;
    await new Promise(res => setTimeout(res, 800 * (tentativa + 1)));
  }
  throw ultimoErro;
}

// Converte o data URL da imagem ("data:image/jpeg;base64,...") no formato do Gemini.
function dadosImagem(dataUrl) {
  const m = /^data:(image\/[a-z0-9.+-]+);base64,(.*)$/i.exec(dataUrl || '');
  return m ? { mimeType: m[1], data: m[2] } : null;
}

// Monta as partes da mensagem de extração (foto do documento + instruções).
function conteudoDocumento(corpo) {
  const instrucoes = `Tipo de documento indicado: ${corpo.docTipo || 'não indicado'}. Lê o documento em anexo e extrai os dados, a data do documento e o nome do paciente.`;
  const img = dadosImagem(corpo.arquivo);
  // Só imagens (fotos) podem ser lidas pela IA nesta versão.
  if (img) return [{ text: instrucoes }, { inlineData: img }];
  return [{ text: `${instrucoes}\n\n(Não foi enviada nenhuma imagem legível. Devolve { "itens": [], "data": "", "paciente": "" }.)` }];
}

// Normaliza uma data para o formato AAAA-MM-DD (aceita "10/12/2026", "2026-12-10"...). Vazio se não der.
function normalizarData(v) {
  const s = String(v || '').trim();
  if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const m = /^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})$/.exec(s);
  if (m) {
    const d = m[1].padStart(2, '0'), mes = m[2].padStart(2, '0');
    const ano = m[3].length === 2 ? '20' + m[3] : m[3];
    return `${ano}-${mes}-${d}`;
  }
  return '';
}

// Converte a resposta da IA em { itens, data, paciente }. Tolerante a cercas de código.
function interpretarExtracao(texto) {
  let t = String(texto || '').trim();
  t = t.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  let dados;
  try { dados = JSON.parse(t); } catch { return { itens: [], data: '', paciente: '' }; }
  const lista = Array.isArray(dados) ? dados : dados?.itens;
  const itens = Array.isArray(lista) ? lista
    .filter(i => i && (i.rotulo || i.valor))
    .slice(0, 60)
    .map(i => {
      const valor = String(i.valor ?? '');
      return { rotulo: String(i.rotulo || 'Dado').slice(0, 80), valor: valor.slice(0, 2000), longo: valor.includes('\n') || undefined };
    }) : [];
  const obj = dados && !Array.isArray(dados) ? dados : {};
  return {
    itens,
    data: normalizarData(obj.data),
    paciente: String(obj.paciente || '').trim().slice(0, 120)
  };
}

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return resposta(405, { erro: 'Método não permitido.' });

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return resposta(500, { erro: 'Chave do Gemini não configurada no servidor (GEMINI_API_KEY).' });

  let corpo;
  try { corpo = JSON.parse(event.body || '{}'); } catch { return resposta(400, { erro: 'Pedido inválido.' }); }

  try {
    // Tarefa 2: extrair as informações de um documento (resposta em JSON).
    if (corpo.tarefa === 'extrair') {
      const texto = await chamarGemini(apiKey, { system: SYSTEM_EXTRACAO, partes: conteudoDocumento(corpo), json: true });
      const dados = interpretarExtracao(texto);
      return resposta(200, { itens: dados.itens, data: dados.data, paciente: dados.paciente });
    }

    // Tarefa 1 (por omissão): responder ao tutor (resposta em texto/lista).
    if (!corpo.pergunta) return resposta(400, { erro: 'Falta a pergunta do tutor.' });
    const contexto = corpo.contexto
      ? `Dados disponíveis do histórico do animal (usa exclusivamente estes dados):\n${corpo.contexto}`
      : 'Não foram fornecidos dados do histórico do animal.';
    const texto = await chamarGemini(apiKey, { system: SYSTEM_PROMPT, partes: [{ text: `${contexto}\n\nPergunta do tutor: ${corpo.pergunta}` }] });
    if (!texto) return resposta(200, { texto: 'Não consegui preparar uma resposta. Tenta reformular a pergunta.' });
    return resposta(200, { texto });
  } catch (erro) {
    return resposta(502, { erro: erro.message || 'Não foi possível falar com a IA.' });
  }
};
