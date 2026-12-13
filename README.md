# PetCare AI

Aplicação web para tutores de animais idosos ou com doença crónica. Junta num só sítio medicação, sintomas, exames e consultas, e usa IA para organizar essa informação e preparar a ida ao veterinário. Organiza informação; não substitui o veterinário.

**Ver online:** https://petcareaiapp.netlify.app/

## Pitch e motion

- Pitch (30 s): https://drive.google.com/file/d/19gQNeOwXK5v6JwUHiVFqL8DOMIy2rS-W/view?usp=sharing
- Motion da app: https://drive.google.com/file/d/1hHoctmfRZzcBgWMfuabb3pGknD0nBeec/view?usp=sharing

## O problema

Quem cuida de um animal com doença crónica gere receitas, alarmes, post-its, resultados de exames e mensagens com a família sobre quem já deu o remédio. A informação fica espalhada e, na consulta, falta sempre algum dado: o último peso, quando começou o sintoma, quantas doses falharam.

## Como funciona

1. **Input:** o tutor regista o animal, os medicamentos e horários, o check-in diário (apetite, água, atividade), sintomas, consultas e fotografias de exames.
2. **IA:** o assistente responde a perguntas com base no perfil do animal, e a app extrai os valores dos exames para o tutor rever e confirmar.
3. **Output:** doses do dia com estado (pendente/dada), evolução do animal, histórico organizado e um resumo para levar à consulta.

## Stack e decisões técnicas

- **Frontend:** HTML, CSS e JavaScript puros (`index.html`, `style.css`, `script.js`). Sem framework nem build, para iterar depressa no protótipo.
- **Dados:** `localStorage` do browser (chave `petcare-ai-v1`). Não há backend nem contas nesta fase.
- **IA:** API Gemini, chamada através de uma Netlify Function (`/.netlify/functions/chat`). A chave fica no servidor e nunca chega ao browser.
- **Deploy:** Netlify, que serve o site estático e a função no mesmo projeto.
- Os restantes pontos onde a IA vai entrar estão assinalados no código com `// AQUI ENTRA A IA`.

## Como correr localmente

```bash
npm install -g netlify-cli
netlify dev
```

Defina a variável de ambiente `GEMINI_API_KEY` (num ficheiro `.env` fora do Git, ou com `netlify env:set GEMINI_API_KEY`). Sem ela, a app abre, mas o assistente não responde.

## Testes

Testámos a versão publicada num percurso completo: registo, doses, exames, agenda e assistente.

**Corrigido:** data do exame gravada errada; marcar uma dose futura sem aviso; alerta de peso logo após o registo; falta de verificação do nome do paciente no exame; agendar num horário que já passou.

## Próximos passos (V2)

- **Gráficos de evolução:** linha do peso e frequência de sintomas, com início de medicação e consultas marcados no gráfico, e escolha do período (7 dias, 30 dias, 3 meses).
- **Foto ou vídeo do sintoma** no registo da evolução.

## Autor

**Emily Curbani** · UX/UI Designer
