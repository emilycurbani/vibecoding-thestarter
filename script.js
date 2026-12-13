/* script.js - Lógica da app PetCareAI.
   A app fala com a IA pela Netlify Function /.netlify/functions/chat
   (código em netlify/functions/chat.js). O front-end NUNCA guarda a chave
   da API: ela vive só no servidor (process.env.GEMINI_API_KEY). */

/* =========================================================
   ONDE A IA ENTRA (ligação real ao serviço)
   1. chamarBackend()   fala com /.netlify/functions/chat
   2. enviarIA()        envia a pergunta do tutor + o contexto dos dados -> resposta em texto
   3. extrairComIA()    envia a foto do documento -> dados extraídos em JSON
   O que NÃO depende da IA fica no código, como proteção:
   urgência, pedidos fora do limite e os resumos locais.
   Nunca colocar a chave da API no front-end.
   LGPD: documentos trazem dados pessoais do tutor. Validar com a
   liderança antes de enviar qualquer dado a um provedor de IA.
   ========================================================= */

/* =========================================================
   1. UTILIDADES (funções pequenas usadas no app todo)
   ========================================================= */
const $ = (sel, el = document) => el.querySelector(sel);
const uid = () => Math.random().toString(36).slice(2, 10);

// Protege contra HTML digitado pelo usuário (evita quebrar a tela ou injetar código)
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));

const z2 = n => String(n).padStart(2, '0');
function isoData(d = new Date()) { return `${d.getFullYear()}-${z2(d.getMonth() + 1)}-${z2(d.getDate())}`; }
const hoje = () => isoData();
function horaAgora() { const d = new Date(); return `${z2(d.getHours())}:${z2(d.getMinutes())}`; }
const agoraISO = () => `${hoje()}T${horaAgora()}`;
function somaDias(iso, n) { const d = new Date(iso.slice(0, 10) + 'T12:00'); d.setDate(d.getDate() + n); return isoData(d); }
function somaMeses(iso, n) { const d = new Date(iso.slice(0, 10) + 'T12:00'); d.setMonth(d.getMonth() + n); return isoData(d); }
function diasAte(iso) { return Math.round((new Date(iso.slice(0, 10) + 'T12:00') - new Date(hoje() + 'T12:00')) / 86400000); }
function fmtData(iso) { if (!iso) return '-'; const [a, m, d] = iso.slice(0, 10).split('-'); return `${d}/${m}/${a}`; }
function fmtCurta(iso) { const [, m, d] = iso.slice(0, 10).split('-'); return `${d}/${m}`; }
const minutos = hhmm => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };
const hhmm = min => { min = ((min % 1440) + 1440) % 1440; return `${z2(Math.floor(min / 60))}:${z2(min % 60)}`; };
const fmtNum = n => Number(n).toLocaleString('pt-BR', { maximumFractionDigits: 2 });
const numero = v => v === '' || v == null ? null : Number(String(v).replace(',', '.'));
const semAcento = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const DIAS_SEMANA = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const MESES = ['jan','fev','mar','abr','mai','jun','jul','ago','set','out','nov','dez'];
const desc = campo => (a, b) => String(b[campo]).localeCompare(String(a[campo])); // mais recente primeiro
const asc = campo => (a, b) => String(a[campo]).localeCompare(String(b[campo]));

/* =========================================================
   2. LISTAS FIXAS (rótulos, ícones, opções)
   ========================================================= */
const PALETA = ['#F59AD8', '#A9C45A', '#F7914A', '#C9C3F7', '#F5B335', '#7FD1B0'];
const TIPOS_COMP = { consulta: 'Consulta', exame: 'Exame', vacina: 'Vacina', retorno: 'Retorno', cuidado: 'Cuidado' };
const ICONES = { consulta: 'stethoscope', exame: 'labs', vacina: 'vaccines', retorno: 'event_repeat', cuidado: 'spa', documento: 'description', tratamento: 'medication' }; // nomes dos ícones Material Symbols
const COR_TIPO = { consulta: '#E6DAFF', exame: '#D7F0FF', vacina: '#FFE3F4', retorno: '#E2F3E8', cuidado: '#FFF4D6', documento: '#EEE9FF', tratamento: '#FFE3F4' };
const DOC_TIPOS = { exame: 'Exame', receita: 'Receita', laudo: 'Laudo', nota: 'Nota fiscal', outro: 'Outro' };
const UNIDADES = ['comprimido', 'cápsula', 'ml', 'mg', 'gotas', 'aplicação'];
const VIAS = ['oral', 'tópica', 'injetável', 'colírio', 'outra'];
const APETITE = { 'nao-comeu': 'Não comeu', pouco: 'Comeu pouco', normal: 'Normal', mais: 'Mais que o normal' };
const AGUA = { menos: 'Menos', normal: 'Normal', mais: 'Mais que o normal' };
const ATIVIDADE = { baixa: 'Baixa', normal: 'Normal', alta: 'Alta' };
const COMPORTAMENTOS = ['Apático', 'Agitado', 'Escondido', 'Normal'];
const SINTOMAS = ['Vômito', 'Diarreia', 'Tosse', 'Mancando', 'Coceira', 'Espirros', 'Falta de ar', 'Convulsão', 'Sangue na urina', 'Perda de equilíbrio'];
const STATUS_DOSE = { pendente: 'Pendente', dada: 'Dada', atrasada: 'Atrasada', pulada: 'Pulada', adiada: 'Adiada' };
const LIMITE_ARQUIVO = 1.5 * 1024 * 1024; // 1,5 MB: o armazenamento do navegador é pequeno
const HORAS_ANTECEDENCIA_DOSE = 3; // ao marcar "Dada", pede confirmação se faltarem mais de X horas (decisão de produto)
const DIAS_ESPERA_AVISO_PESO = 3;  // não cobra peso nos primeiros X dias após cadastrar o pet

/* =========================================================
   3. ESTADO E ARMAZENAMENTO
   Todos os dados ficam no navegador (localStorage).
   Em produção isso vira uma API + banco de dados.
   ========================================================= */
const CHAVE = 'petcare-ai-v1';

function estadoVazio() {
  return {
    usuario: 'Você',          // quem registra (prepara o compartilhamento da V2)
    petAtivo: null,
    pets: [], tratamentos: [], doses: [], compromissos: [],
    registros: [],            // Histórico: consultas, exames, documentos, vacinas
    evolucao: [],             // registros de peso, apetite, sintomas etc.
    perguntasVet: [],         // perguntas guardadas para a consulta
    feedbacks: [], dispensados: [], notificados: [],
    config: { toleranciaMin: 60, lacunaPesoDias: 30 }
  };
}
function carregar() {
  try { const t = localStorage.getItem(CHAVE); if (t) return { ...estadoVazio(), ...JSON.parse(t) }; } catch (e) {}
  return estadoVazio();
}
function salvar() {
  ui.desfazer = null; // qualquer nova gravação encerra a chance de desfazer a ação anterior
  try { localStorage.setItem(CHAVE, JSON.stringify(estado)); }
  catch (e) { toast('Não foi possível salvar. O armazenamento do navegador pode estar cheio (arquivos grandes).'); }
}
let estado = carregar();

// Estado só da interface (não é salvo): aba atual, filtros, conversa da IA
const ui = { desfazer: null, timerDesfazer: null, aba: 'inicio', agendaVista: 'hoje', agendaFiltro: 'todos', histBusca: '', histTipo: 'todos', histPeriodo: 'todos', evoFiltro: 'todos', inicioTodos: false, mensagens: [] };

/* =========================================================
   4. CONSULTAS AOS DADOS (regras de negócio)
   ========================================================= */
const pet = () => estado.pets.find(p => p.id === estado.petAtivo);
const nomePet = id => estado.pets.find(p => p.id === id)?.nome || '';
const doPet = lista => lista.filter(x => x.petId === estado.petAtivo);
// Ícone Material Symbols: ic('nome') gera o <span> do ícone
const ic = (nome, extra = '') => `<span class="ms ${extra}" aria-hidden="true">${nome}</span>`;
const avatar = p => p.foto ? `<img src="${p.foto}" alt="Foto de ${esc(p.nome)}">` : ic('pets');
// Avatar pequeno e redondo (usado no seletor do topo)
const miniAvatar = p => `<span class="mini" style="--cor:${p.cor}">${p.foto ? `<img src="${p.foto}" alt="">` : ic('pets')}</span>`;

function idadeTexto(p) {
  if (p.nascimento) {
    const meses = Math.floor((new Date() - new Date(p.nascimento + 'T12:00')) / (30.44 * 86400000));
    return meses >= 12 ? `${Math.floor(meses / 12)} anos` : `${meses} meses`;
  }
  return p.idadeAprox ? `~${p.idadeAprox} anos` : 'Idade não informada';
}

// Tratamento: a dose atual é a última versão (alterar a dose cria nova versão, sem apagar a anterior)
const doseAtual = t => t.versoes[t.versoes.length - 1];
const fmtDose = t => { const v = doseAtual(t); return `${fmtNum(v.dose)} ${v.unidade}`; };

// Lista os horários do dia de um tratamento (horários fixos ou intervalo em horas)
// Frequência válida numa data: mudar horários cria uma nova versão (o histórico de adesão continua correto)
function freqEm(t, data = hoje()) {
  const vs = (t.freqVersoes || []).filter(v => v.desde <= data);
  return vs.length ? vs[vs.length - 1].frequencia : t.frequencia;
}
// Lista os horários de um tratamento numa data (horários fixos ou intervalo em horas)
function horariosDo(t, data = hoje()) {
  const f = freqEm(t, data);
  if (f.tipo === 'horarios') return [...f.horarios].sort();
  const lista = [], passo = f.intervaloH * 60, inicio = minutos(f.primeiro);
  for (let i = 0; i < Math.floor(1440 / passo); i++) lista.push(hhmm(inicio + i * passo));
  return lista.sort();
}
const tratamentoAtivoEm = (t, data) => t.status === 'ativo' && t.inicio <= data && (t.continuo || !t.fim || t.fim >= data);

// Doses de um dia, com status calculado:
// pendente, dada, pulada, adiada ou atrasada (passou da janela de tolerância)
function dosesDoDia(data = hoje(), todosPets = false) {
  const lista = [];
  estado.tratamentos
    .filter(t => (todosPets || t.petId === estado.petAtivo) && tratamentoAtivoEm(t, data))
    .forEach(t => horariosDo(t, data).forEach(hora => {
      // no dia do cadastro, horários que já tinham passado não contam (evita "atrasada" injusta)
      if (t.criadoEm && data === t.criadoEm.slice(0, 10) && hora < t.criadoEm.slice(11, 16)) return;
      const reg = estado.doses.find(d => d.tratamentoId === t.id && d.data === data && d.hora === hora);
      let status = reg ? reg.status : 'pendente';
      const horaEfetiva = reg?.status === 'adiada' ? reg.adiadaPara : hora;
      const aberta = status === 'pendente' || status === 'adiada';
      if (aberta && data < hoje()) status = 'atrasada';
      if (aberta && data === hoje() && minutos(horaAgora()) > minutos(horaEfetiva) + Number(estado.config.toleranciaMin)) status = 'atrasada';
      lista.push({ t, hora, horaEfetiva, status, reg, data });
    }));
  return lista.sort((a, b) => a.horaEfetiva.localeCompare(b.horaEfetiva));
}

// Conta doses por status num período (usado na adesão e nos resumos)
function adesao(desde, ate = hoje(), tratamentoId = null) {
  const c = { dada: 0, pulada: 0, atrasada: 0, adiada: 0, pendente: 0 };
  for (let d = desde; d <= ate; d = somaDias(d, 1))
    dosesDoDia(d).filter(x => !tratamentoId || x.t.id === tratamentoId).forEach(x => c[x.status]++);
  return c;
}

const porDataHora = (a, b) => (a.data + (a.hora || '')).localeCompare(b.data + (b.hora || ''));
function proximosCompromissos(dias = 7) {
  const limite = somaDias(hoje(), dias);
  return doPet(estado.compromissos).filter(c => !c.concluido && c.data >= hoje() && c.data <= limite).sort(porDataHora);
}
const ultimoPeso = () => doPet(estado.evolucao).filter(e => e.peso != null).sort(desc('dataHora'));
const docsPendentes = () => doPet(estado.registros).filter(r => r.tipo === 'documento' && !r.revisado);

// Pendências do Início: só o que não aparece em outro bloco (doses atrasadas já ficam em Doses de hoje)
function pendencias() {
  const p = [];
  doPet(estado.compromissos).filter(c => !c.concluido && c.data < hoje())
    .forEach(c => p.push({ texto: `${TIPOS_COMP[c.tipo]} de ${fmtData(c.data)} sem registro`, acao: 'concluir-comp', alvo: c.id }));
  docsPendentes().forEach(r => p.push({ texto: `Documento não revisado: ${r.arquivo?.nome || 'sem nome'}`, acao: 'revisar-doc', alvo: r.id }));
  return p;
}

// Aviso de lacuna: só avisa que falta registro, não interpreta saúde
function avisoLacuna() {
  const chave = `lacuna-${estado.petAtivo}-${hoje()}`;
  if (estado.dispensados.includes(chave)) return null;
  const pesos = ultimoPeso();
  if (!pesos.length) {
    // Pet recém-cadastrado: não cobra peso nos primeiros dias (evita aviso logo após o cadastro).
    const p = pet();
    const diasCadastro = p?.criadoEm ? -diasAte(p.criadoEm) : Infinity;
    return diasCadastro >= DIAS_ESPERA_AVISO_PESO ? { chave, texto: 'Ainda não há registro de peso.' } : null;
  }
  const dias = -diasAte(pesos[0].dataHora);
  return dias >= estado.config.lacunaPesoDias ? { chave, texto: `Sem registro de peso há ${dias} dias.` } : null;
}

function variacaoPeso(atual, anterior) {
  const dif = atual.peso - anterior.peso, pct = dif / anterior.peso * 100;
  const s = dif >= 0 ? '+' : '';
  return `${s}${fmtNum(dif)} kg (${s}${pct.toFixed(1).replace('.', ',')}%) desde ${fmtCurta(anterior.dataHora)}`;
}

function quandoTexto(c) {
  const d = diasAte(c.data);
  const dia = d === 0 ? 'Hoje' : d === 1 ? 'Amanhã' : d === -1 ? 'Ontem' : `${DIAS_SEMANA[new Date(c.data + 'T12:00').getDay()]} ${fmtCurta(c.data)}`;
  return c.hora ? `${dia}, ${c.hora}` : dia;
}

/* =========================================================
   5. RENDERIZAÇÃO GERAL
   render() redesenha cabeçalho + aba atual sempre que algo muda.
   ========================================================= */
function render() {
  renderTopo();
  const pg = $('#pagina');
  if (!estado.pets.length || !pet()) {
    if (estado.pets.length) estado.petAtivo = estado.pets[0].id;
    else { pg.innerHTML = telaBoasVindas(); marcarAba(); return; }
  }
  pg.innerHTML = { inicio: paginaInicio, agenda: paginaAgenda, historico: paginaHistorico, evolucao: paginaEvolucao }[ui.aba]();
  if (ui.aba === 'historico') renderHistLista();
  marcarAba();
}
function marcarAba() {
  document.querySelectorAll('.aba').forEach(b => b.setAttribute('aria-current', b.dataset.aba === ui.aba ? 'page' : 'false'));
}

// Cabeçalho: título + seletor de pet (só aparece com 2 ou mais pets)
function renderTopo() {
  const p = pet();
  const titulos = { inicio: 'Início', agenda: 'Agenda', historico: 'Histórico', evolucao: 'Evolução' };
  let seletor = '';
  if (estado.pets.length > 1) {
    seletor = `<div class="sel-wrap">${miniAvatar(p)}<label for="sel-pet" class="sr">Pet ativo</label>
      <select id="sel-pet" class="sel-pet" data-muda="pet">
        ${estado.pets.map(x => `<option value="${x.id}" ${x.id === estado.petAtivo ? 'selected' : ''}>${esc(x.nome)}</option>`).join('')}
      </select></div>`;
  } else if (p) seletor = `<div class="sel-wrap">${miniAvatar(p)}<span class="pill-pet">${esc(p.nome)}</span></div>`;
  $('#topo').innerHTML = `
    <div>
      <p class="ola">${ui.aba === 'inicio' ? 'Bem-vindo(a) de volta,' : 'PetCare AI'}</p>
      <h1>${ui.aba === 'inicio' && p ? 'Cuidados de ' + esc(p.nome) : titulos[ui.aba]}</h1>
    </div>
    <div class="topo-dir">${seletor}<button class="btn-icone" data-acao="config" aria-label="Configurações">${ic('settings')}</button></div>`;
}

// Pergunta sobre lembretes logo depois do primeiro tratamento (só uma vez, só se ainda não decidiu)
const devePerguntarLembretes = () => 'Notification' in window && Notification.permission === 'default' && !estado.config.lembretePerguntado;
function perguntarLembretes(t) {
  estado.config.lembretePerguntado = true; salvar();
  abrirModal('Quer ser avisado?', `
    <div class="pergunta-lembrete">
      <span class="pergunta-ico">${ic('notifications_active')}</span>
      <p>Posso avisar nos horários de <strong>${esc(t.nome)}</strong>: ${horariosDo(t).join(', ')}.</p>
      <p class="nota">O navegador vai pedir sua permissão. Neste protótipo, os avisos funcionam com a página aberta.</p>
    </div>
    <div class="acoes-form">
      <button type="button" class="btn btn-fantasma" data-acao="fechar-modal">Agora não</button>
      <button type="button" class="btn btn-primario" data-acao="ativar-lembretes">${ic('notifications_active')} Ativar lembretes</button>
    </div>`);
}

// Tela sem nenhum pet cadastrado
function telaBoasVindas() {
  return `<div class="boas-vindas">
    <div class="emoji" aria-hidden="true">${ic('pets')}</div>
    <h2>Vamos começar</h2>
    <p class="nota">Cadastre seu pet para organizar medicamentos, consultas, exames e a evolução da saúde dele.</p>
    <div class="acoes">
      <button class="btn btn-primario" data-acao="novo-pet">Cadastrar pet</button>
      <button class="btn" data-acao="exemplo">Ver com dados de exemplo</button>
    </div>
  </div>`;
}

/* =========================================================
   6. ABA INÍCIO
   Não cria dados próprios: agrega Agenda, Histórico e Evolução.
   ========================================================= */
function paginaInicio() {
  const p = pet();
  const semDados = !doPet(estado.tratamentos).length && !doPet(estado.compromissos).length && !doPet(estado.registros).length && !doPet(estado.evolucao).length;
  const lacuna = avisoLacuna();
  const pend = pendencias();
  const doses = dosesDoDia(hoje(), ui.inicioTodos);
  const comps = proximosCompromissos(7);
  const peso = ultimoPeso();
  const sintoma = doPet(estado.evolucao).filter(e => e.sintoma).sort(desc('dataHora'))[0];

  return `
  <section class="carrossel" aria-label="Seus pets">
    ${estado.pets.map(cartaoPet).join('')}
    <button class="pet-card novo" data-acao="novo-pet">${ic('add')}Novo pet</button>
  </section>

  ${lacuna ? `<div class="aviso" role="status">${ic('scale')}<div style="flex:1"><p>${lacuna.texto}</p>
      <div class="acoes"><button class="btn btn-pequeno" data-acao="registrar-evo" data-modo="peso">Registrar peso</button>
      <button class="btn btn-pequeno btn-fantasma" data-acao="dispensar" data-chave="${lacuna.chave}">Ok</button></div></div></div>` : ''}

  ${semDados ? `<section class="card"><h3>Primeiros passos com ${esc(p.nome)}</h3><div class="passos">
      <button class="pendencia passo" data-acao="novo-trat"><b>1</b><span style="flex:1;color:var(--tinta)">Cadastrar um medicamento</span>${ic('chevron_right')}</button>
      <button class="pendencia passo" data-acao="novo-comp"><b>2</b><span style="flex:1;color:var(--tinta)">Agendar consulta ou exame</span>${ic('chevron_right')}</button>
      <button class="pendencia passo" data-acao="upload"><b>3</b><span style="flex:1;color:var(--tinta)">Enviar um documento</span>${ic('chevron_right')}</button>
    </div></section>` : ''}

  <div class="colunas"><div class="col">
  <section id="doses-hoje">
    <div class="sec-topo"><h2>Doses de hoje</h2>
      ${estado.pets.length > 1 ? `<button class="link" data-acao="inicio-todos">${ui.inicioTodos ? 'Só ' + esc(p.nome) : 'Todos os pets'}</button>` : ''}
    </div>
    ${doses.length ? linhaTempo(doses, ui.inicioTodos)
                   : `<p class="vazio">Nenhuma dose programada para hoje.</p>`}
  </section>

  ${pend.length ? `<section><div class="sec-topo"><h2>Pendências</h2></div><div class="lista">
      ${pend.map(x => `<button class="pendencia" data-acao="${x.acao}" data-id="${x.alvo}">${esc(x.texto)}<span>Resolver ${ic('chevron_right')}</span></button>`).join('')}
    </div></section>` : ''}

  </div><div class="col">
  <section>
    <div class="sec-topo"><h2>Registro rápido</h2></div>
    <div class="rapido">
      <button data-acao="checkin">${ic('fact_check')}Check-in</button>
      <button data-acao="registrar-evo" data-modo="peso">${ic('scale')}Peso</button>
      <button data-acao="registrar-evo" data-modo="sintoma">${ic('sick')}Sintoma</button>
      <button data-acao="registrar-evo" data-modo="nota">${ic('edit_note')}Observação</button>
    </div>
    ${checkinFeito()}
  </section>

  <section>
    <div class="sec-topo"><h2>Próximos 7 dias</h2><button class="link" data-acao="novo-comp">Adicionar</button></div>
    ${comps.length ? comps.map(cartaoComp).join('') : `<p class="vazio">Nenhum compromisso nos próximos 7 dias.</p>`}
  </section>

  <section>
    <div class="sec-topo"><h2>Última evolução</h2><button class="link" data-acao="aba" data-aba="evolucao">Ver tudo</button></div>
    <div class="metricas">
      <div class="metrica m-roxo"><span>${ic('scale')} Peso</span><strong>${peso[0] ? fmtNum(peso[0].peso) + ' kg' : 'Sem registro'}</strong><small>${peso[0] ? fmtData(peso[0].dataHora) : ''}</small></div>
      <div class="metrica m-rosa"><span>${ic('sick')} Último sintoma</span><strong style="font-size:16px">${sintoma ? esc(sintoma.sintoma) : 'Nenhum'}</strong><small>${sintoma ? fmtData(sintoma.dataHora) : ''}</small></div>
    </div>
  </section>

  <section>
    <div class="sec-topo"><h2>Pergunte ao assistente</h2></div>
    <div class="botoes-topo">
      <button class="btn btn-pequeno" data-acao="perguntar" data-q="Faça um resumo dos últimos 7 dias">${ic('auto_awesome')} Resumo da semana</button>
      <button class="btn btn-pequeno" data-acao="perguntar" data-q="O que aconteceu desde a última consulta?">${ic('auto_awesome')} Desde a última consulta</button>
      <button class="btn btn-pequeno" data-acao="perguntar" data-q="Qual foi o último peso registrado?">${ic('auto_awesome')} Último peso</button>
    </div>
  </section>
  </div></div>`;
}

// Check-in diário: apetite, água e atividade em um toque (já começa em "normal")
// Check-in diário: apetite, água e atividade (registro de hoje, se já existir)
const checkinDeHoje = () => doPet(estado.evolucao).find(e => e.checkin && e.dataHora.slice(0, 10) === hoje());
const comoEsta = p => `Como ${p.sexo === 'macho' ? 'está o' : p.sexo === 'femea' ? 'está a' : 'está'} ${esc(p.nome)} hoje?`;

// Card que aparece abaixo do Registro rápido depois do check-in
function checkinFeito() {
  const feito = checkinDeHoje();
  if (!feito) return '';
  return `<div class="card checkin feito">
    <div class="sec-topo" style="margin:0"><h3>${ic('check_circle')} Check-in de hoje feito</h3>
      <button class="link" data-acao="checkin">${ic('edit')} Editar</button></div>
    <p class="nota">Apetite ${APETITE[feito.apetite].toLowerCase()} · água ${AGUA[feito.agua].toLowerCase()} · atividade ${ATIVIDADE[feito.atividade].toLowerCase()}</p>
  </div>`;
}

// Popup do check-in: tudo começa em "Normal" (ou com os valores de hoje, na edição); o tutor toca só no que mudou
function formCheckin() {
  const p = pet(), feito = checkinDeHoje();
  const v = feito || { apetite: 'normal', agua: 'normal', atividade: 'normal' };
  const grupo = (nome, rotulo, mapa, chaves) => `<fieldset class="checkin-linha"><legend>${rotulo}</legend><div class="chips-opcoes">
    ${chaves.map(k => `<label><input type="radio" name="${nome}" value="${k}" ${k === v[nome] ? 'checked' : ''}><span>${mapa[k]}</span></label>`).join('')}</div></fieldset>`;
  abrirModal(comoEsta(p), `<form novalidate class="checkin">
    <p class="nota">${feito ? 'Ajuste o que mudou desde o check-in.' : 'Já começa em "Normal". Toque só no que mudou.'}</p>
    ${grupo('apetite', `${ic('restaurant')} Apetite`, APETITE, ['nao-comeu', 'pouco', 'normal', 'mais'])}
    ${grupo('agua', `${ic('water_drop')} Água`, AGUA, ['menos', 'normal', 'mais'])}
    ${grupo('atividade', `${ic('directions_run')} Atividade`, ATIVIDADE, ['baixa', 'normal', 'alta'])}
    ${botoesForm(feito ? 'Salvar alterações' : 'Salvar check-in')}
  </form>`, fd => {
    const dados = { apetite: fd.get('apetite'), agua: fd.get('agua'), atividade: fd.get('atividade') };
    if (feito) { Object.assign(feito, dados); return void toast('Check-in atualizado.'); }
    estado.evolucao.push({ id: uid(), petId: estado.petAtivo, dataHora: agoraISO(), checkin: true, peso: null, ...dados,
      sintoma: '', intensidade: '', comportamento: '', nota: '', registradoPor: estado.usuario });
    toast('Check-in salvo.');
  });
}

// Card do pet no carrossel: tocar em qualquer parte seleciona; "Ver ficha" abre os detalhes
function cartaoPet(p) {
  return `<div class="pet-card ${p.id === estado.petAtivo ? 'ativo' : ''}" style="--cor:${p.cor}" data-acao="selecionar-pet" data-id="${p.id}">
    <button class="hero" data-acao="selecionar-pet" data-id="${p.id}" aria-label="Selecionar ${esc(p.nome)}" aria-pressed="${p.id === estado.petAtivo}">${avatar(p)}</button>
    <div class="info"><small>${idadeTexto(p)}</small><strong>${esc(p.nome)}</strong>
      <button class="link link-ficha" data-acao="ficha-pet" data-id="${p.id}">Ver ficha ${ic('chevron_right')}</button></div>
  </div>`;
}

// Item da linha do tempo de doses (hora à esquerda, card à direita)
// Linha do tempo de doses: agrupa por horário e oferece "marcar todas" quando há 2 ou mais abertas
function linhaTempo(doses, mostrarPet = false) {
  const grupos = [];
  doses.forEach(d => {
    const g = grupos.find(x => x.hora === d.horaEfetiva);
    g ? g.itens.push(d) : grupos.push({ hora: d.horaEfetiva, itens: [d] });
  });
  return `<div class="linha-tempo">${grupos.map(g => {
    const abertas = g.itens.filter(d => !['dada', 'pulada'].includes(d.reg?.status));
    return `<div class="item"><div class="hora">${g.hora}</div><div class="grupo-doses">
      ${g.itens.map(d => cardDose(d, mostrarPet)).join('')}
      ${abertas.length > 1 ? `<button class="btn btn-pequeno btn-bloco" data-acao="doses-todas" data-hora-efetiva="${g.hora}" data-data="${g.itens[0].data}" data-todos="${mostrarPet ? '1' : ''}">${ic('done_all')} Marcar as ${abertas.length} como dadas</button>` : ''}
    </div></div>`;
  }).join('')}</div>`;
}

// Card de uma dose: só "Dada" fica visível; Adiar e Pular ficam no menu "mais opções"
function cardDose(d, mostrarPet = false) {
  const t = d.t, dono = estado.pets.find(p => p.id === t.petId);
  const attrs = `data-t="${t.id}" data-hora="${d.hora}" data-data="${d.data}"`;
  const fechada = d.reg && (d.reg.status === 'dada' || d.reg.status === 'pulada');
  return `<div class="card dose">
    <div class="dose-topo">
      ${mostrarPet && dono ? miniAvatar(dono) : ''}
      <div style="flex:1"><strong>${mostrarPet ? esc(dono?.nome) + ' · ' : ''}${esc(t.nome)}</strong>
        <small>${fmtDose(t)}${t.via ? ' · ' + t.via : ''}${d.horaEfetiva !== d.hora ? ` · adiada, era ${d.hora}` : ''}</small></div>
      <span class="chip st-${d.status}">${STATUS_DOSE[d.status]}</span>
    </div>
    ${t.instrucoes ? `<p class="nota">${esc(t.instrucoes)}</p>` : ''}
    ${fechada ? `<p class="nota">${d.reg.status === 'dada' ? 'Dada' : 'Pulada'} por ${esc(d.reg.registradoPor)} às ${d.reg.em.slice(11, 16)}${d.reg.motivo ? '. Motivo: ' + esc(d.reg.motivo) : ''}</p>` : ''}
    <div class="acoes acoes-dose">
      ${fechada
        ? `<button class="btn btn-pequeno btn-fantasma" data-acao="dose-desfazer" ${attrs}>${ic('undo')} Desfazer</button>`
        : `<button class="btn btn-pequeno btn-primario" data-acao="dose-dada" ${attrs}>${ic('check')} Dada</button>
           <details class="mais"><summary aria-label="Mais opções para ${esc(t.nome)}">${ic('more_horiz')}</summary>
             <div class="menu">
               <button data-acao="dose-adiar" ${attrs}>${ic('snooze')} Adiar</button>
               <button data-acao="dose-pular" ${attrs}>${ic('block')} Pular dose</button>
             </div></details>`}
    </div>
  </div>`;
}

// Card de compromisso (consulta, exame, vacina, retorno, cuidado)
function cartaoComp(c) {
  const [, m, d] = c.data.split('-');
  const atrasado = c.data < hoje();
  return `<div class="card comp">
    <div class="comp-ico" style="background:${COR_TIPO[c.tipo]}" aria-hidden="true">${ic(ICONES[c.tipo])}</div>
    <div class="comp-info">
      <strong>${TIPOS_COMP[c.tipo]}${c.vacinaNome ? ': ' + esc(c.vacinaNome) : ''}</strong>
      <small>${quandoTexto(c)}${c.local ? ' · ' + esc(c.local) : ''}${c.repeticao && c.repeticao !== '0' ? ' · ' + ic('repeat') : ''}</small>
      ${c.motivo ? `<p class="nota">${esc(c.motivo)}</p>` : ''}
      ${atrasado ? `<span class="chip st-atrasada" style="margin-top:6px">Sem registro</span>` : ''}
      <div class="acoes">
        ${['consulta', 'retorno'].includes(c.tipo) && !atrasado ? `<button class="btn btn-pequeno" data-acao="preparar-consulta">${ic('auto_awesome')} Preparar consulta</button>` : ''}
        <button class="btn btn-pequeno ${atrasado ? 'btn-primario' : 'btn-fantasma'}" data-acao="concluir-comp" data-id="${c.id}">Concluir e registrar</button>
        <button class="btn btn-pequeno btn-fantasma" data-acao="editar-comp" data-id="${c.id}">${ic('edit')} Editar</button>
      </div>
    </div>
    <div class="comp-dia"><strong>${d}</strong><small>${MESES[Number(m) - 1]}</small></div>
  </div>`;
}

/* =========================================================
   7. ABA AGENDA
   Tratamentos (horários e doses) + compromissos com data.
   ========================================================= */
function paginaAgenda() {
  const vistas = [['hoje', 'Hoje'], ['proximos', 'Próximos 14 dias'], ['tratamentos', 'Tratamentos']];
  const filtros = [['todos', 'Todos'], ['medicamentos', '' + ic('medication') + ' Medicamentos'], ['consulta', '' + ic('stethoscope') + ' Consultas'], ['exame', '' + ic('labs') + ' Exames'], ['vacina', '' + ic('vaccines') + ' Vacinas'], ['retorno', '' + ic('repeat') + ' Retornos'], ['cuidado', '' + ic('spa') + ' Cuidados']];
  let conteudo = '';
  if (ui.agendaVista === 'hoje') conteudo = agendaHoje();
  if (ui.agendaVista === 'proximos') conteudo = agendaProximos();
  if (ui.agendaVista === 'tratamentos') conteudo = agendaTratamentos();
  return `
    <div class="botoes-topo">
      <button class="btn btn-primario" data-acao="novo-trat">${ic('add')} Tratamento</button>
      <button class="btn" data-acao="novo-comp">${ic('add')} Compromisso</button>
    </div>
    <div class="segmentos" role="group" aria-label="Visualização">
      ${vistas.map(([v, r]) => `<button data-acao="agenda-vista" data-v="${v}" aria-pressed="${ui.agendaVista === v}">${r}</button>`).join('')}
    </div>
    ${ui.agendaVista !== 'tratamentos' ? `<div class="filtros" role="group" aria-label="Filtrar por tipo">
      ${filtros.map(([v, r]) => `<button class="filtro" data-acao="agenda-filtro" data-v="${v}" aria-pressed="${ui.agendaFiltro === v}">${r}</button>`).join('')}
    </div>` : ''}
    ${conteudo}`;
}
const mostraDoses = () => ['todos', 'medicamentos'].includes(ui.agendaFiltro);
const filtraComp = c => ui.agendaFiltro === 'todos' || ui.agendaFiltro === c.tipo;

function agendaHoje() {
  const doses = mostraDoses() ? dosesDoDia() : [];
  const atrasados = doPet(estado.compromissos).filter(c => !c.concluido && c.data < hoje() && filtraComp(c)).sort(porDataHora);
  const comps = doPet(estado.compromissos).filter(c => !c.concluido && c.data === hoje() && filtraComp(c)).sort(porDataHora);
  const secCompromissos = ui.agendaFiltro === 'medicamentos' ? '' : `
    ${atrasados.length ? `<section><h2>Sem registro</h2><div style="margin-top:12px">${atrasados.map(cartaoComp).join('')}</div></section>` : ''}
    <section><h2>Compromissos de hoje</h2><div style="margin-top:12px">${comps.length ? comps.map(cartaoComp).join('') : '<p class="vazio">Nada agendado para hoje.</p>'}</div></section>`;
  const secDoses = mostraDoses() ? `<section><h2>Doses de hoje</h2><div style="margin-top:12px">${doses.length ? linhaTempo(doses) : '<p class="vazio">Nenhuma dose hoje.</p>'}</div></section>` : '';
  // Com o filtro "Medicamentos" só há doses: elas vão para a coluna da esquerda, como nos outros filtros
  if (ui.agendaFiltro === 'medicamentos') return `<div class="colunas"><div class="col">${secDoses}</div><div class="col"></div></div>`;
  return `<div class="colunas"><div class="col">${secCompromissos}</div><div class="col">${secDoses}</div></div>`;
}

function agendaProximos() {
  let html = '';
  for (let i = 0; i < 14; i++) {
    const dia = somaDias(hoje(), i);
    const comps = doPet(estado.compromissos).filter(c => !c.concluido && c.data === dia && filtraComp(c)).sort(porDataHora);
    const nDoses = mostraDoses() ? dosesDoDia(dia).length : 0;
    if (!comps.length && !nDoses) continue;
    const rotulo = i === 0 ? 'Hoje' : i === 1 ? 'Amanhã' : `${DIAS_SEMANA[new Date(dia + 'T12:00').getDay()]} ${fmtCurta(dia)}`;
    html += `<section><h3>${rotulo}</h3><div style="margin-top:10px">
      ${comps.map(cartaoComp).join('')}
      ${nDoses ? `<p class="nota">${ic('medication')} ${nDoses} dose(s) programada(s)</p>` : ''}
    </div></section>`;
  }
  return html || '<section><p class="vazio">Nada programado nos próximos 14 dias.</p></section>';
}

function agendaTratamentos() {
  const lista = doPet(estado.tratamentos);
  const grupo = (titulo, st) => {
    const itens = lista.filter(t => t.status === st);
    return itens.length ? `<section><h2>${titulo}</h2><div class="lista" style="margin-top:12px">${itens.map(cartaoTrat).join('')}</div></section>` : '';
  };
  return (grupo('Em uso', 'ativo') + grupo('Pausados', 'pausado') + grupo('Encerrados', 'encerrado'))
    || '<section><p class="vazio">Nenhum tratamento cadastrado.</p></section>';
}

// Card de tratamento com adesão dos últimos 7 dias e histórico de versões da dose
function cartaoTrat(t) {
  const ad = t.status === 'ativo' ? adesao(somaDias(hoje(), -7), somaDias(hoje(), -1), t.id) : null;
  const statusChip = { ativo: '<span class="chip st-dada">Em uso</span>', pausado: '<span class="chip st-adiada">Pausado</span>', encerrado: '<span class="chip st-pulada">Encerrado</span>' }[t.status];
  return `<div class="card">
    <div class="trat-topo">
      <span class="comp-ico" style="background:${COR_TIPO.tratamento}" aria-hidden="true">${ic('medication')}</span>
      <div><strong>${esc(t.nome)}</strong><small>${fmtDose(t)} · ${horariosDo(t).join(', ')}</small></div>
      ${statusChip}
    </div>
    <dl class="dl">
      ${t.via ? `<dt>Via</dt><dd>${t.via}</dd>` : ''}
      <dt>Período</dt><dd>${fmtData(t.inicio)} até ${t.continuo ? 'uso contínuo' : fmtData(t.encerradoEm || t.fim)}</dd>
      ${t.prescritor ? `<dt>Prescrito por</dt><dd>${esc(t.prescritor)}</dd>` : ''}
      ${t.instrucoes ? `<dt>Instruções</dt><dd>${esc(t.instrucoes)}</dd>` : ''}
      <dt>Registrado por</dt><dd>${esc(t.registradoPor)}</dd>
    </dl>
    ${ad ? `<p class="nota">Últimos 7 dias: ${ad.dada} dadas · ${ad.pulada} puladas · ${ad.atrasada} atrasadas</p>` : ''}
    ${t.versoes.length > 1 || (t.freqVersoes || []).length > 1 ? `<details><summary>Histórico de alterações</summary><ul class="nota">
      ${t.versoes.map(v => `<li>Dose ${fmtNum(v.dose)} ${v.unidade} desde ${fmtData(v.desde)}</li>`).join('')}
      ${(t.freqVersoes || []).length > 1 ? t.freqVersoes.map(v => `<li>Horários ${horariosDo({ frequencia: v.frequencia })} desde ${fmtData(v.desde)}</li>`).join('') : ''}</ul></details>` : ''}
    <div class="acoes">
      <button class="btn btn-pequeno" data-acao="editar-trat" data-id="${t.id}">${ic('edit')} Editar</button>
      ${t.status !== 'encerrado' ? `<button class="btn btn-pequeno btn-fantasma" data-acao="pausar-trat" data-id="${t.id}">${t.status === 'pausado' ? 'Retomar' : 'Pausar'}</button>
        <button class="btn btn-pequeno btn-fantasma" data-acao="encerrar-trat" data-id="${t.id}">Encerrar</button>` : ''}
    </div>
  </div>`;
}

/* =========================================================
   8. ABA HISTÓRICO
   O que já aconteceu. Ponto principal de envio de documentos.
   ========================================================= */
function paginaHistorico() {
  const pend = docsPendentes();
  const trats = doPet(estado.tratamentos);
  return `
    <div class="botoes-topo">
      <button class="btn btn-primario" data-acao="upload">${ic('description')} Enviar documento</button>
      <button class="btn" data-acao="nova-consulta">${ic('add')} Consulta</button>
      <button class="btn" data-acao="novo-exame">${ic('add')} Exame</button>
    </div>

    ${pend.length ? `<section class="card destaque">
      <h3>Pendentes de revisão (${pend.length})</h3>
      <p class="nota">Estes dados ainda não entram nos resumos do assistente.</p>
      <div class="lista" style="margin-top:10px">
        ${pend.map(r => `<button class="pendencia" data-acao="revisar-doc" data-id="${r.id}">${ic('description')} ${esc(r.arquivo?.nome)}<span>Revisar ${ic('chevron_right')}</span></button>`).join('')}
      </div></section>` : ''}

    <div class="colunas"><div class="col">
    <section>
      <div class="filtros-form">
        <label class="sr" for="busca">Buscar no histórico</label>
        <input id="busca" type="search" placeholder="Buscar por exame, veterinário, motivo..." value="${esc(ui.histBusca)}" data-muda="hist-busca">
        <select data-muda="hist-tipo" aria-label="Tipo">
          ${[['todos', 'Todos os tipos'], ['consulta', 'Consultas'], ['exame', 'Exames'], ['documento', 'Documentos'], ['vacina', 'Vacinas']]
            .map(([v, r]) => `<option value="${v}" ${ui.histTipo === v ? 'selected' : ''}>${r}</option>`).join('')}
        </select>
        <select data-muda="hist-periodo" aria-label="Período">
          ${[['todos', 'Todo o período'], ['30', 'Últimos 30 dias'], ['90', 'Últimos 3 meses'], ['365', 'Último ano']]
            .map(([v, r]) => `<option value="${v}" ${ui.histPeriodo === v ? 'selected' : ''}>${r}</option>`).join('')}
        </select>
      </div>
      <div class="acoes"><button class="btn btn-pequeno" data-acao="resumir-periodo">${ic('auto_awesome')} Resumir este período</button></div>
    </section>

    <section><h2>Linha do tempo</h2><div class="lista" id="hist-lista" style="margin-top:12px"></div></section>

    </div><div class="col">
    <section><h2>Medicamentos</h2><p class="nota">Mesmo Tratamento cadastrado na Agenda.</p>
      <div class="lista" style="margin-top:12px">
        ${trats.length ? trats.sort(desc('inicio')).map(t => `<div class="reg">
            <span class="comp-ico" style="background:${COR_TIPO.tratamento}" aria-hidden="true">${ic('medication')}</span>
            <span class="reg-info"><strong>${esc(t.nome)} · ${fmtDose(t)}</strong>
            <small>${fmtData(t.inicio)} até ${t.continuo && t.status !== 'encerrado' ? 'uso contínuo' : fmtData(t.encerradoEm || t.fim)}${t.prescritor ? ' · ' + esc(t.prescritor) : ''}</small></span>
            <span class="chip ${t.status === 'ativo' ? 'st-dada' : 'st-pulada'}">${t.status === 'ativo' ? 'Em uso' : t.status === 'pausado' ? 'Pausado' : 'Encerrado'}</span>
          </div>`).join('') : '<p class="vazio">Nenhum medicamento cadastrado.</p>'}
      </div>
    </section>
    </div></div>`;
}

// A lista é desenhada separada para a busca não perder o foco enquanto o usuário digita
function renderHistLista() {
  const alvo = $('#hist-lista'); if (!alvo) return;
  const termo = semAcento(ui.histBusca.trim());
  const desde = ui.histPeriodo === 'todos' ? '0000' : somaDias(hoje(), -Number(ui.histPeriodo));
  const lista = doPet(estado.registros)
    .filter(r => ui.histTipo === 'todos' || r.tipo === ui.histTipo)
    .filter(r => r.data >= desde)
    .filter(r => !termo || semAcento(JSON.stringify([r.motivo, r.vet, r.orientacoes, r.exameTipo, r.laboratorio, r.arquivo?.nome, r.vacinaNome, r.observacoes, r.extraido])).includes(termo))
    .sort(desc('data'));
  alvo.innerHTML = lista.length ? lista.map(r => `
    <button class="reg" data-acao="ver-reg" data-id="${r.id}">
      <span class="comp-ico" style="background:${COR_TIPO[r.tipo]}" aria-hidden="true">${ic(ICONES[r.tipo])}</span>
      <span class="reg-info"><strong>${esc(tituloReg(r))}</strong><small>${fmtData(r.data)}${r.vet ? ' · ' + esc(r.vet) : ''}${r.laboratorio ? ' · ' + esc(r.laboratorio) : ''}</small></span>
      ${r.tipo === 'documento' && !r.revisado ? '<span class="chip st-adiada">Não revisado</span>' : ''}
    </button>`).join('')
    : `<p class="vazio">Nenhum registro encontrado.${termo || ui.histTipo !== 'todos' || ui.histPeriodo !== 'todos' ? ' <button class="link" data-acao="limpar-filtros">Limpar filtros</button>' : ''}</p>`;
}
function tituloReg(r) {
  if (r.tipo === 'consulta') return 'Consulta' + (r.motivo ? ': ' + r.motivo : '');
  if (r.tipo === 'exame') return 'Exame: ' + r.exameTipo;
  if (r.tipo === 'vacina') return 'Vacina: ' + (r.vacinaNome || '');
  return `${DOC_TIPOS[r.docTipo] || 'Documento'}: ${r.arquivo?.nome || ''}`;
}

/* =========================================================
   9. ABA EVOLUÇÃO
   Registros curtos e frequentes. Gráficos ficam para a V2.
   ========================================================= */
function paginaEvolucao() {
  const regs = doPet(estado.evolucao).sort(desc('dataHora'));
  const pesos = regs.filter(r => r.peso != null);
  const ultimo = campo => regs.find(r => r[campo]);
  const ap = ultimo('apetite'), ag = ultimo('agua'), at = ultimo('atividade'), si = ultimo('sintoma');
  const filtros = [['todos', 'Todos'], ['peso', 'Peso'], ['apetite', 'Apetite'], ['agua', 'Água'], ['comportamento', 'Comportamento'], ['sintoma', 'Sintomas'], ['atividade', 'Atividade'], ['nota', 'Observações']];
  const visiveis = ui.evoFiltro === 'todos' ? regs : regs.filter(r => r[ui.evoFiltro] != null && r[ui.evoFiltro] !== '');
  return `
    <div class="botoes-topo">
      <button class="btn btn-primario" data-acao="registrar-evo">${ic('add')} Novo registro</button>
      <button class="btn" data-acao="resumir-evo">${ic('auto_awesome')} Resumir evolução</button>
    </div>

    <section class="metricas" aria-label="Último valor de cada indicador">
      <div class="metrica m-roxo"><span>${ic('scale')} Peso</span><strong>${pesos[0] ? fmtNum(pesos[0].peso) + ' kg' : 'Sem registro'}</strong>
        <small>${pesos[0] ? (pesos[1] ? variacaoPeso(pesos[0], pesos[1]) : 'Primeiro registro, ' + fmtCurta(pesos[0].dataHora)) : ''}</small></div>
      <div class="metrica m-rosa"><span>${ic('restaurant')} Apetite</span><strong>${ap ? APETITE[ap.apetite] : '-'}</strong><small>${ap ? fmtData(ap.dataHora) : 'Sem registro'}</small></div>
      <div class="metrica m-verde"><span>${ic('water_drop')} Água</span><strong>${ag ? AGUA[ag.agua] : '-'}</strong><small>${ag ? fmtData(ag.dataHora) : 'Sem registro'}</small></div>
      <div class="metrica m-amarelo"><span>${ic('directions_run')} Atividade</span><strong>${at ? ATIVIDADE[at.atividade] : '-'}</strong><small>${at ? fmtData(at.dataHora) : 'Sem registro'}</small></div>
    </section>
    <div class="card" style="margin-top:12px"><strong>${ic('sick')} Último sintoma:</strong> ${si ? `${esc(si.sintoma)}${si.intensidade ? ' (' + si.intensidade + ')' : ''}, ${fmtData(si.dataHora)}` : 'nenhum registrado'}</div>
    <p class="nota">Os gráficos de evolução entram na V2. A variação de peso é só um cálculo, sem avaliação de saúde.</p>

    <section>
      <h2>Registros</h2>
      <div class="filtros" role="group" aria-label="Filtrar por indicador">
        ${filtros.map(([v, r]) => `<button class="filtro" data-acao="evo-filtro" data-v="${v}" aria-pressed="${ui.evoFiltro === v}">${r}</button>`).join('')}
      </div>
      <div class="lista" style="margin-top:12px">
        ${visiveis.length ? visiveis.map(itemEvolucao).join('') : '<p class="vazio">Nenhum registro ainda.</p>'}
      </div>
    </section>`;
}
function itemEvolucao(r) {
  const partes = [];
  if (r.peso != null) partes.push(`${ic('scale')} ${fmtNum(r.peso)} kg`);
  if (r.apetite) partes.push(`${ic('restaurant')} ${APETITE[r.apetite]}`);
  if (r.agua) partes.push(`${ic('water_drop')} ${AGUA[r.agua]}`);
  if (r.atividade) partes.push(`${ic('directions_run')} ${ATIVIDADE[r.atividade]}`);
  if (r.comportamento) partes.push(`${ic('pets')} ${esc(r.comportamento)}`);
  if (r.sintoma) partes.push(`${ic('sick')} ${esc(r.sintoma)}${r.intensidade ? ' (' + r.intensidade + ')' : ''}`);
  return `<div class="card">
    <div class="dose-topo"><strong>${fmtData(r.dataHora)} · ${r.dataHora.slice(11, 16)}</strong>
      <button class="link" data-acao="editar-evo" data-id="${r.id}">${ic('edit')} Editar</button></div>
    <div class="acoes" style="margin-top:6px">${partes.map(p => `<span class="chip st-pendente">${p}</span>`).join('')}</div>
    ${r.nota ? `<p class="nota">${esc(r.nota)}</p>` : ''}
    <p class="nota">Registrado por ${esc(r.registradoPor)}</p>
  </div>`;
}

/* =========================================================
   10. MODAL E FORMULÁRIOS
   abrirModal(título, html, aoEnviar): se o html tiver um <form>,
   aoEnviar recebe os dados. Retornar false mantém o modal aberto.
   ========================================================= */
function abrirModal(titulo, html, aoEnviar, aoMontar) {
  $('#modal-titulo').textContent = titulo;
  const corpo = $('#modal-corpo');
  corpo.innerHTML = html;
  $('.modal-caixa').classList.remove('larga'); // cada modal começa no tamanho padrão
  $('#modal').hidden = false;
  const form = $('form', corpo);
  if (form && aoEnviar) form.onsubmit = e => {
    e.preventDefault();
    Promise.resolve(aoEnviar(new FormData(form), form)).then(r => {
      if (r === false || r === 'manual') return;
      fecharModal(); salvar(); render();
    });
  };
  if (form) form.addEventListener('input', e => {
    if (!e.target.classList.contains('invalido')) return;
    document.getElementById(e.target.getAttribute('aria-describedby'))?.remove();
    e.target.classList.remove('invalido'); e.target.removeAttribute('aria-invalid'); e.target.removeAttribute('aria-describedby');
  });
  aoMontar?.(corpo);
  setTimeout(() => corpo.querySelector('input:not([type=hidden]),select,textarea,button')?.focus(), 30);
}
function fecharModal() { $('#modal').hidden = true; $('#modal-corpo').innerHTML = ''; }
// Mostra o erro embaixo do campo, marca o campo e leva o foco até ele.
// campo pode ser o name do campo ou o próprio elemento.
function erro(form, msg, campo) {
  limparErros(form);
  const el = campo instanceof Element ? campo : campo ? form.querySelector(`[name="${campo}"]`) : null;
  const resumo = $('.erro', form);
  if (!el) { if (resumo) resumo.textContent = msg; return false; }
  const id = 'erro-' + uid();
  el.classList.add('invalido');
  el.setAttribute('aria-invalid', 'true');
  el.setAttribute('aria-describedby', id);
  (el.closest('.linha-horario') || el).insertAdjacentHTML('afterend', `<p class="erro-campo" id="${id}">${ic('error')} ${esc(msg)}</p>`); // em linhas com botão, a mensagem vai embaixo da linha
  if (resumo) resumo.textContent = 'Revise o campo destacado.';
  el.focus();
  el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  return false;
}
function limparErros(form) {
  form.querySelectorAll('.erro-campo').forEach(e => e.remove());
  form.querySelectorAll('.invalido').forEach(e => { e.classList.remove('invalido'); e.removeAttribute('aria-invalid'); e.removeAttribute('aria-describedby'); });
  const r = $('.erro', form); if (r) r.textContent = '';
}

// Executa uma ação e oferece "Desfazer" por 10 segundos (guarda uma cópia do estado de antes)
function acaoComDesfazer(msg, fn) {
  const antes = JSON.stringify(estado);
  fn(); salvar(); render();
  ui.desfazer = antes;
  clearTimeout(ui.timerDesfazer);
  ui.timerDesfazer = setTimeout(() => { ui.desfazer = null; }, 10000);
  toast(msg, `<button class="btn btn-pequeno" data-acao="desfazer">${ic('undo')} Desfazer</button>`, 10000);
}
const botoesForm = (rotulo = 'Salvar') => `<p class="erro" role="alert"></p><div class="acoes-form">
  <button type="button" class="btn btn-fantasma" data-acao="fechar-modal">Cancelar</button>
  <button type="submit" class="btn btn-primario">${rotulo}</button></div>`;

// Janela de confirmação (excluir etc.)
function confirmar(texto, aoConfirmar, rotulo = 'Excluir') {
  abrirModal('Confirmar', `<p>${texto}</p><div class="acoes-form">
    <button type="button" class="btn btn-fantasma" data-acao="fechar-modal">Cancelar</button>
    <button type="button" class="btn btn-perigo" id="btn-confirmar">${rotulo}</button></div>`, null,
    c => { $('#btn-confirmar', c).onclick = () => { aoConfirmar(); fecharModal(); salvar(); render(); }; });
}

function lerArquivo(file) {
  return new Promise((ok, falha) => { const fr = new FileReader(); fr.onload = () => ok(fr.result); fr.onerror = falha; fr.readAsDataURL(file); });
}

/* ---------- 10.1 Cadastro do pet ---------- */
// Reduz a imagem escolhida (lado maior até 1200 px) para caber no armazenamento do navegador
function reduzirImagem(file, max = 1200) {
  return new Promise((ok, falha) => {
    const url = URL.createObjectURL(file), im = new Image();
    im.onload = () => {
      const r = Math.min(1, max / Math.max(im.naturalWidth, im.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(im.naturalWidth * r); c.height = Math.round(im.naturalHeight * r);
      c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url); ok(c.toDataURL('image/jpeg', 0.85));
    };
    im.onerror = () => { URL.revokeObjectURL(url); falha(); };
    im.src = url;
  });
}

// Editor de foto: arrastar para posicionar, zoom (barra ou roda do mouse), girar e centralizar.
// Gera um recorte quadrado. Guarda a foto original e a posição para poder reajustar depois.
function criarEditorFoto(raiz) {
  const area = $('.editor-area', raiz), img = $('.editor-img', raiz), zoom = $('.ed-zoom', raiz);
  let fonte = null, w = 0, h = 0, S = 1, ox = 0, oy = 0, removida = false, arrasto = null;
  const V = () => area.clientWidth;                         // lado da área quadrada
  const base = () => Math.max(V() / w, V() / h);            // escala mínima para cobrir a área
  function desenhar() {
    S = base() * Number(zoom.value);
    ox = Math.min(0, Math.max(V() - w * S, ox));             // não deixa sobrar borda vazia
    oy = Math.min(0, Math.max(V() - h * S, oy));
    img.style.width = w * S + 'px'; img.style.height = h * S + 'px';
    img.style.transform = `translate(${ox}px, ${oy}px)`;
  }
  function centralizar() { zoom.value = 1; S = base(); ox = (V() - w * S) / 2; oy = (V() - h * S) / 2; desenhar(); }
  function aplicarCorte(c) { zoom.value = c.zoom; S = base() * c.zoom; ox = V() / 2 - c.cx * w * S; oy = V() / 2 - c.cy * h * S; desenhar(); }
  function carregar(src, corte) {
    return new Promise((ok, falha) => {
      const im = new Image();
      im.onload = () => {
        fonte = im; w = im.naturalWidth; h = im.naturalHeight; removida = false;
        img.src = src; raiz.hidden = false;
        requestAnimationFrame(() => { corte ? aplicarCorte(corte) : centralizar(); ok(); });
      };
      im.onerror = falha; im.src = src;
    });
  }
  // Zoom mantendo o centro da área no mesmo ponto da foto
  zoom.oninput = () => {
    const cx = (V() / 2 - ox) / S, cy = (V() / 2 - oy) / S, Sn = base() * Number(zoom.value);
    ox = V() / 2 - cx * Sn; oy = V() / 2 - cy * Sn; desenhar();
  };
  area.addEventListener('wheel', e => {
    if (!fonte) return; e.preventDefault();
    zoom.value = Math.min(3, Math.max(1, Number(zoom.value) - e.deltaY * 0.002)); zoom.oninput();
  }, { passive: false });
  // Arrastar com mouse ou dedo
  area.onpointerdown = e => { if (!fonte) return; area.setPointerCapture(e.pointerId); arrasto = { x: e.clientX, y: e.clientY, ox, oy }; area.classList.add('arrastando'); };
  area.onpointermove = e => { if (!arrasto) return; ox = arrasto.ox + e.clientX - arrasto.x; oy = arrasto.oy + e.clientY - arrasto.y; desenhar(); };
  area.onpointerup = area.onpointercancel = () => { arrasto = null; area.classList.remove('arrastando'); };
  // Teclado: setas movem a foto
  area.onkeydown = e => {
    const d = { ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, -10], ArrowDown: [0, 10] }[e.key];
    if (!d || !fonte) return; e.preventDefault(); ox += d[0]; oy += d[1]; desenhar();
  };
  // Girar 90° gera uma nova imagem-fonte já girada
  async function girar() {
    const c = document.createElement('canvas'); c.width = h; c.height = w;
    const x = c.getContext('2d'); x.translate(h, 0); x.rotate(Math.PI / 2); x.drawImage(fonte, 0, 0);
    await carregar(c.toDataURL('image/jpeg', 0.9));
  }
  // Recorte final: o que está dentro da área, em 512×512
  function exportar(tam = 512) {
    const c = document.createElement('canvas'); c.width = c.height = tam;
    c.getContext('2d').drawImage(fonte, -ox / S, -oy / S, V() / S, V() / S, 0, 0, tam, tam);
    return c.toDataURL('image/jpeg', 0.85);
  }
  return {
    carregar, centralizar, girar, exportar,
    corte: () => ({ cx: (V() / 2 - ox) / S / w, cy: (V() / 2 - oy) / S / h, zoom: Number(zoom.value) }),
    original: () => fonte.src,
    temFoto: () => !!fonte && !removida,
    foiRemovida: () => removida,
    remover() { removida = true; fonte = null; raiz.hidden = true; }
  };
}

function formPet(p = null, focarFoto = false) {
  const v = p || { vet: {} };
  let editor = null;
  abrirModal(p ? 'Editar pet' : 'Novo pet', `<form novalidate>
    <p class="rotulo">Foto</p>
    <div class="foto-campo">
      <input id="f-foto" type="file" name="foto" accept="image/*" class="input-arquivo">
      <label for="f-foto" class="btn btn-pequeno">${ic('add_a_photo')} <span id="rot-foto">${v.foto ? 'Trocar foto' : 'Escolher foto'}</span></label>
    </div>
    <div class="editor-foto" id="editor-foto" hidden>
      <div class="editor-area" tabindex="0" aria-label="Área de recorte. Arraste a foto ou use as setas do teclado para posicionar.">
        <img class="editor-img" alt="" draggable="false"><div class="editor-mascara"></div>
      </div>
      <div class="editor-zoom">${ic('zoom_out')}<input type="range" class="ed-zoom" min="1" max="3" step="0.01" value="1" aria-label="Zoom">${ic('zoom_in')}</div>
      <div class="editor-botoes">
        <button type="button" class="btn btn-pequeno" id="ed-girar">${ic('rotate_right')} Girar</button>
        <button type="button" class="btn btn-pequeno" id="ed-centralizar">${ic('center_focus_strong')} Centralizar</button>
        <button type="button" class="btn btn-pequeno btn-fantasma" id="ed-remover">${ic('delete')} Remover foto</button>
      </div>
      <p class="ajuda">Arraste para posicionar e use o zoom para cortar. O círculo mostra como a foto aparece na ficha e no seletor; nos cards aparece a faixa central.</p>
    </div>
    <label for="f-nome">Nome *</label><input id="f-nome" name="nome" value="${esc(v.nome)}" required>
    <label for="f-esp">Espécie *</label>
    <select id="f-esp" name="especie">${[['cao', 'Cão'], ['gato', 'Gato'], ['outro', 'Outro']].map(([k, r]) => `<option value="${k}" ${v.especie === k ? 'selected' : ''}>${r}</option>`).join('')}</select>
    <div class="linha2">
      <div><label for="f-nasc">Data de nascimento</label><input id="f-nasc" type="date" name="nascimento" value="${v.nascimento || ''}" max="${hoje()}"></div>
      <div><label for="f-idade">ou idade aproximada</label><input id="f-idade" type="number" min="0" max="40" name="idadeAprox" value="${v.idadeAprox || ''}" placeholder="anos"></div>
    </div>
    <label for="f-raca">Raça</label><input id="f-raca" name="raca" list="racas" value="${esc(v.raca)}" placeholder="Ex.: Labrador ou Sem raça definida">
    <datalist id="racas"><option>Sem raça definida</option><option>Labrador</option><option>Poodle</option><option>Shih-tzu</option><option>Yorkshire</option><option>Golden Retriever</option><option>Siamês</option><option>Persa</option></datalist>
    <div class="linha2">
      <div><label for="f-sexo">Sexo</label><select id="f-sexo" name="sexo"><option value="">Não informado</option>
        <option value="macho" ${v.sexo === 'macho' ? 'selected' : ''}>Macho</option><option value="femea" ${v.sexo === 'femea' ? 'selected' : ''}>Fêmea</option></select></div>
      <div><label class="check" style="margin-top:42px"><input type="checkbox" name="castrado" ${v.castrado ? 'checked' : ''}> Castrado</label></div>
    </div>
    ${p ? '' : `<label for="f-peso">Peso atual (kg)</label><input id="f-peso" name="peso" inputmode="decimal" placeholder="Ex.: 12,4">`}
    <label for="f-cond">Condições crônicas e diagnósticos</label>
    <textarea id="f-cond" name="condicoes" placeholder="Uma por linha. Ex.: Doença renal crônica (diagnóstico em 03/2025)">${esc(v.condicoes)}</textarea>
    <label for="f-alerg">Alergias e restrições alimentares</label>
    <textarea id="f-alerg" name="alergias" placeholder="Uma por linha">${esc(v.alergias)}</textarea>
    <p class="rotulo">Veterinário responsável</p>
    <input name="vetNome" placeholder="Nome" value="${esc(v.vet?.nome)}" aria-label="Nome do veterinário">
    <div class="linha2" style="margin-top:8px">
      <input name="vetClinica" placeholder="Clínica" value="${esc(v.vet?.clinica)}" aria-label="Clínica">
      <input name="vetTel" type="tel" placeholder="Telefone" value="${esc(v.vet?.telefone)}" aria-label="Telefone da clínica">
    </div>
    ${botoesForm(p ? 'Salvar' : 'Cadastrar')}
  </form>`, async (fd, form) => {
    const nome = fd.get('nome').trim();
    if (!nome) return erro(form, 'Informe o nome do pet.', 'nome');
    if (!fd.get('nascimento') && !fd.get('idadeAprox')) return erro(form, 'Informe a data de nascimento ou a idade aproximada.', 'nascimento');
    const pesoNum = numero(fd.get('peso'));
    if (pesoNum != null && (isNaN(pesoNum) || pesoNum <= 0 || pesoNum > 150)) return erro(form, 'Peso inválido. Digite em kg (ex.: 12,4).', 'peso');
    const dados = {
      nome, especie: fd.get('especie'), nascimento: fd.get('nascimento') || null, idadeAprox: numero(fd.get('idadeAprox')),
      raca: fd.get('raca').trim(), sexo: fd.get('sexo'), castrado: !!fd.get('castrado'),
      condicoes: fd.get('condicoes').trim(), alergias: fd.get('alergias').trim(),
      vet: { nome: fd.get('vetNome').trim(), clinica: fd.get('vetClinica').trim(), telefone: fd.get('vetTel').trim() }
    };
    // Foto: salva o recorte (usado na tela), a original e a posição (para reajustar depois)
    if (editor.temFoto()) Object.assign(dados, { foto: editor.exportar(), fotoOriginal: editor.original(), fotoCorte: editor.corte() });
    else if (editor.foiRemovida()) Object.assign(dados, { foto: null, fotoOriginal: null, fotoCorte: null });
    if (p) Object.assign(p, dados);
    else {
      const novo = { id: uid(), cor: PALETA[estado.pets.length % PALETA.length], criadoEm: hoje(), ...dados };
      estado.pets.push(novo); estado.petAtivo = novo.id;
      if (pesoNum) estado.evolucao.push({ id: uid(), petId: novo.id, dataHora: agoraISO(), peso: pesoNum, registradoPor: estado.usuario });
      toast(`${nome} cadastrado(a).`);
    }
  }, corpo => {
    editor = criarEditorFoto($('#editor-foto', corpo));
    const campo = $('[name=foto]', corpo), form = $('form', corpo);
    if (v.foto) editor.carregar(v.fotoOriginal || v.foto, v.fotoCorte).then(() => { if (focarFoto) $('#editor-foto', corpo).scrollIntoView({ block: 'center' }); });
    campo.onchange = async () => {
      const file = campo.files[0]; if (!file) return;
      if (!file.type.startsWith('image/')) return erro(form, 'Escolha um arquivo de imagem (JPG ou PNG).', 'foto');
      try { await editor.carregar(await reduzirImagem(file)); $('#rot-foto', corpo).textContent = 'Trocar foto'; limparErros(form); }
      catch (e) { erro(form, 'Não foi possível abrir esta imagem. Tente JPG ou PNG.', 'foto'); }
    };
    $('#ed-girar', corpo).onclick = () => editor.girar();
    $('#ed-centralizar', corpo).onclick = () => editor.centralizar();
    $('#ed-remover', corpo).onclick = () => { editor.remover(); campo.value = ''; $('#rot-foto', corpo).textContent = 'Escolher foto'; };
  });
}

// Ficha do pet (como a tela de perfil da referência)
function fichaPet(id) {
  const p = estado.pets.find(x => x.id === id); if (!p) return;
  const pesoAtual = estado.evolucao.filter(e => e.petId === id && e.peso != null).sort(desc('dataHora'))[0];
  abrirModal(p.nome, `
    <div class="ficha-hero" style="--cor:${p.cor}">${avatar(p)}
      <button class="btn btn-pequeno ficha-ajustar" data-acao="ajustar-foto" data-id="${p.id}">${ic(p.foto ? 'crop' : 'add_a_photo')} ${p.foto ? 'Ajustar foto' : 'Adicionar foto'}</button></div>
    <div class="stats">
      <div class="stat"><span class="ico">${ic('pets')}</span><small>Espécie</small><strong>${{ cao: 'Cão', gato: 'Gato' }[p.especie] || 'Outro'}</strong></div>
      <div class="stat"><span class="ico">${ic(p.sexo === 'femea' ? 'female' : p.sexo === 'macho' ? 'male' : 'pets')}</span><small>Sexo</small><strong>${{ macho: 'Macho', femea: 'Fêmea' }[p.sexo] || '-'}</strong></div>
      <div class="stat"><span class="ico">${ic('cake')}</span><small>Idade</small><strong>${idadeTexto(p)}</strong></div>
      <div class="stat"><span class="ico">${ic('scale')}</span><small>Peso</small><strong>${pesoAtual ? fmtNum(pesoAtual.peso) + ' kg' : '-'}</strong></div>
    </div>
    <dl class="dl">
      <dt>Raça</dt><dd>${esc(p.raca) || '-'}</dd>
      <dt>Castrado</dt><dd>${p.castrado ? 'Sim' : 'Não informado'}</dd>
      <dt>Condições</dt><dd>${esc(p.condicoes) || 'Nenhuma informada'}</dd>
      <dt>Alergias</dt><dd>${esc(p.alergias) || 'Nenhuma informada'}</dd>
      <dt>Veterinário</dt><dd>${esc([p.vet?.nome, p.vet?.clinica].filter(Boolean).join(', ')) || '-'}${p.vet?.telefone ? `<br><a href="tel:${esc(p.vet.telefone)}">${esc(p.vet.telefone)}</a>` : ''}</dd>
    </dl>
    <div class="acoes-form">
      <button class="btn btn-perigo" data-acao="excluir-pet" data-id="${p.id}">Excluir pet</button>
      <button class="btn btn-primario" data-acao="editar-pet" data-id="${p.id}">Editar</button>
    </div>`);
}

/* ---------- 10.2 Tratamento (medicamento) ---------- */
// Cadastro rápido: medicamento, dose, horários e duração. O resto fica em "Mais detalhes".
// depois: função chamada ao salvar (ex.: voltar para a etapa pós-consulta)
function formTratamento(t = null, depois = null) {
  const vets = [...new Set(estado.pets.map(p => p.vet?.nome).filter(Boolean))];
  const v = t ? doseAtual(t) : { dose: '', unidade: UNIDADES[0] };
  const f = t ? t.frequencia : { tipo: 'horarios', horarios: ['08:00'] };
  const dur = t ? (t.continuo ? 'continuo' : 'data') : 'continuo';
  const temDetalhes = t && (t.via || t.instrucoes || t.prescritor || f.tipo === 'intervalo');
  const opt = (lista, atual) => lista.map(u => `<option ${u === atual ? 'selected' : ''}>${u}</option>`).join('');
  const linhaHorario = h => `<div class="linha-horario"><input type="time" name="horario" value="${h}" aria-label="Horário">
    <button type="button" class="btn-icone btn-icone-p" data-remover-horario aria-label="Remover horário">${ic('close')}</button></div>`;
  abrirModal(t ? `Editar ${t.nome}` : 'Novo tratamento', `<form novalidate>
    ${t ? `<p class="nota">Mudanças de dose e horário valem a partir de hoje. O histórico anterior é mantido.</p>` : ''}
    <label for="t-nome">Medicamento *</label><input id="t-nome" name="nome" list="meds" value="${esc(t?.nome)}" placeholder="Ex.: Benazepril">
    <datalist id="meds"><option>Benazepril</option><option>Metimazol</option><option>Ômega 3</option><option>Meloxicam</option><option>Furosemida</option><option>Prednisolona</option></datalist>
    <div class="linha2">
      <div><label for="t-dose">Dose *</label><input id="t-dose" name="dose" inputmode="decimal" placeholder="Ex.: 1" value="${v.dose}"></div>
      <div><label for="t-un">Unidade</label><select id="t-un" name="unidade">${opt(UNIDADES, v.unidade)}</select></div>
    </div>

    <div id="bloco-horarios" ${f.tipo === 'intervalo' ? 'hidden' : ''}>
      <p class="rotulo">Horários *</p>
      <div id="horarios-lista">${(f.tipo === 'horarios' ? f.horarios : ['08:00']).map(linhaHorario).join('')}</div>
      <button type="button" class="btn btn-pequeno btn-fantasma" id="add-horario">${ic('add')} Adicionar horário</button>
    </div>
    <div id="bloco-intervalo" ${f.tipo === 'intervalo' ? '' : 'hidden'}>
      <p class="rotulo">A cada quantas horas? *</p>
      <div class="linha2"><input name="intervaloH" type="number" min="1" max="24" placeholder="Ex.: 8" aria-label="Intervalo em horas" value="${f.intervaloH || ''}">
        <input name="primeiro" type="time" value="${f.primeiro || '08:00'}" aria-label="Primeiro horário"></div>
    </div>

    <fieldset><legend class="rotulo">Por quanto tempo? *</legend>
      <div class="opcoes-duracao">
        <label class="opcao"><input type="radio" name="duracao" value="continuo" ${dur === 'continuo' ? 'checked' : ''}><span>Uso contínuo</span></label>
        <label class="opcao"><input type="radio" name="duracao" value="dias" ${dur === 'dias' ? 'checked' : ''}><span>Por X dias</span></label>
        <label class="opcao"><input type="radio" name="duracao" value="data" ${dur === 'data' ? 'checked' : ''}><span>Até uma data</span></label>
      </div>
      <div id="campo-dias" hidden><label for="t-dias">Quantos dias?</label><input id="t-dias" name="dias" type="number" min="1" max="365" placeholder="Ex.: 10"></div>
      <div id="campo-fim" ${dur === 'data' ? '' : 'hidden'}><label for="t-fim">Até quando?</label><input id="t-fim" type="date" name="fim" value="${t?.fim || ''}"></div>
    </fieldset>

    <details class="mais-detalhes" ${temDetalhes ? 'open' : ''}>
      <summary>${ic('tune')} Mais detalhes (opcional)</summary>
      <label class="check"><input type="checkbox" name="usarIntervalo" ${f.tipo === 'intervalo' ? 'checked' : ''}> Usar intervalo de horas em vez de horários fixos</label>
      <label for="t-via">Via</label><select id="t-via" name="via"><option value="">Não informada</option>${opt(VIAS, t?.via)}</select>
      <label for="t-ini">Início</label><input id="t-ini" type="date" name="inicio" value="${t?.inicio || hoje()}" ${t ? 'readonly' : ''}>
      <label for="t-inst">Instruções</label><input id="t-inst" name="instrucoes" placeholder="Ex.: dar com comida" value="${esc(t?.instrucoes)}">
      <label for="t-presc">Quem prescreveu</label><input id="t-presc" name="prescritor" list="vets" value="${esc(t?.prescritor)}">
      <datalist id="vets">${vets.map(x => `<option>${esc(x)}</option>`).join('')}</datalist>
    </details>

    ${botoesForm(t ? 'Salvar alterações' : 'Salvar')}
    ${t ? `<div class="zona-perigo"><p class="nota">Excluir apaga também o histórico de doses. Para parar o uso e manter o histórico, use "Encerrar" no card.</p>
      <button type="button" class="btn btn-pequeno btn-perigo" data-acao="excluir-trat" data-id="${t.id}">Excluir tratamento</button></div>` : ''}
  </form>`, (fd, form) => {
    const nome = fd.get('nome').trim(), dose = numero(fd.get('dose')), unidade = fd.get('unidade');
    if (!nome) return erro(form, 'Informe o medicamento.', 'nome');
    if (!dose || isNaN(dose) || dose <= 0) return erro(form, 'Informe a dose (número maior que zero).', 'dose');
    let frequencia;
    if (!fd.get('usarIntervalo')) {
      const campos = [...form.querySelectorAll('[name=horario]')];
      if (!campos.length) return erro(form, 'Adicione pelo menos um horário.', $('#add-horario', form));
      const vazio = campos.find(c => !c.value);
      if (vazio) return erro(form, 'Preencha este horário ou remova a linha.', vazio);
      frequencia = { tipo: 'horarios', horarios: [...new Set(campos.map(c => c.value))].sort() };
    } else {
      const h = Number(fd.get('intervaloH'));
      if (!h || h < 1 || h > 24) return erro(form, 'Intervalo entre 1 e 24 horas.', 'intervaloH');
      frequencia = { tipo: 'intervalo', intervaloH: h, primeiro: fd.get('primeiro') || '08:00' };
    }
    const inicio = fd.get('inicio') || hoje();
    const duracao = fd.get('duracao');
    let fim = null;
    if (duracao === 'dias') {
      const n = Number(fd.get('dias'));
      if (!n || n < 1) return erro(form, 'Informe quantos dias (1 ou mais).', 'dias');
      fim = somaDias(inicio, n - 1);
    }
    if (duracao === 'data') {
      fim = fd.get('fim');
      if (!fim) return erro(form, 'Informe até quando vai o tratamento.', 'fim');
      if (fim < inicio) return erro(form, 'A data de fim é anterior ao início.', 'fim');
    }
    const continuo = duracao === 'continuo';
    const dados = { nome, via: fd.get('via'), fim, continuo, instrucoes: fd.get('instrucoes').trim(), prescritor: fd.get('prescritor').trim() };

    if (!t) {
      const novo = { id: uid(), petId: estado.petAtivo, ...dados, frequencia, inicio,
        status: 'ativo', versoes: [{ dose, unidade, desde: inicio }], registradoPor: estado.usuario, criadoEm: agoraISO() };
      estado.tratamentos.push(novo);
      toast(`${nome} adicionado à Agenda.`);
      if (depois) { fecharModal(); salvar(); render(); depois(); return 'manual'; }
      if (devePerguntarLembretes()) { fecharModal(); salvar(); render(); perguntarLembretes(novo); return 'manual'; }
      return;
    }
    // Edição: dados simples são atualizados; dose e horários ganham nova versão a partir de hoje
    Object.assign(t, dados);
    const desde = hoje() > t.inicio ? hoje() : t.inicio;
    const vAtual = doseAtual(t);
    if (dose !== vAtual.dose || unidade !== vAtual.unidade) {
      if (vAtual.desde === desde) Object.assign(vAtual, { dose, unidade });
      else t.versoes.push({ dose, unidade, desde });
    }
    if (JSON.stringify(frequencia) !== JSON.stringify(t.frequencia)) {
      if (!t.freqVersoes) t.freqVersoes = [{ frequencia: t.frequencia, desde: t.inicio }];
      const ultima = t.freqVersoes[t.freqVersoes.length - 1];
      if (ultima.desde === desde) ultima.frequencia = frequencia; else t.freqVersoes.push({ frequencia, desde });
      t.frequencia = frequencia;
    }
    toast('Tratamento atualizado. O histórico anterior foi mantido.');
    if (depois) { fecharModal(); salvar(); render(); depois(); return 'manual'; }
  }, corpo => {
    const lista = $('#horarios-lista', corpo);
    $('#add-horario', corpo).onclick = () => { lista.insertAdjacentHTML('beforeend', linhaHorario('')); lista.lastElementChild.querySelector('input').focus(); };
    lista.onclick = e => {
      const b = e.target.closest('[data-remover-horario]'); if (!b) return;
      const linha = b.parentElement;
      if (linha.nextElementSibling?.classList.contains('erro-campo')) linha.nextElementSibling.remove(); // leva junto a mensagem de erro
      linha.remove();
    };
    // Mostra só os campos da opção escolhida
    const usarInt = $('[name=usarIntervalo]', corpo);
    usarInt.onchange = () => { $('#bloco-horarios', corpo).hidden = usarInt.checked; $('#bloco-intervalo', corpo).hidden = !usarInt.checked; };
    corpo.querySelectorAll('[name=duracao]').forEach(r => r.onchange = () => {
      $('#campo-dias', corpo).hidden = r.value !== 'dias' || !r.checked;
      $('#campo-fim', corpo).hidden = r.value !== 'data' || !r.checked;
    });
  });
}


/* ---------- 10.3 Compromisso ---------- */
function formCompromisso(c = null) {
  const v = c || { tipo: 'consulta', data: hoje(), hora: '', repeticao: '0', antecedencia: 1440 };
  const sel = (val, atual) => String(val) === String(atual) ? 'selected' : '';
  abrirModal(c ? 'Editar compromisso' : 'Novo compromisso', `<form novalidate>
    <label for="c-tipo">Tipo *</label>
    <select id="c-tipo" name="tipo">${Object.entries(TIPOS_COMP).map(([k, r]) => `<option value="${k}" ${sel(k, v.tipo)}>${r}</option>`).join('')}</select>
    <div class="linha2">
      <div><label for="c-data">Data *</label><input id="c-data" type="date" name="data" value="${v.data}"></div>
      <div><label for="c-hora">Hora</label><input id="c-hora" type="time" name="hora" value="${v.hora || ''}"></div>
    </div>
    <div id="campos-vacina" ${v.tipo === 'vacina' ? '' : 'hidden'}>
      <div class="linha2">
        <div><label for="c-vac">Vacina</label><input id="c-vac" name="vacinaNome" placeholder="Ex.: V10, Antirrábica" value="${esc(v.vacinaNome)}"></div>
        <div><label for="c-vdose">Nº da dose</label><input id="c-vdose" name="vacinaDose" placeholder="Ex.: reforço anual" value="${esc(v.vacinaDose)}"></div>
      </div>
    </div>
    <label for="c-local">Local ou veterinário</label><input id="c-local" name="local" value="${esc(v.local)}">
    <label for="c-mot">Motivo ou preparo</label><input id="c-mot" name="motivo" placeholder="Ex.: jejum de 8 h" value="${esc(v.motivo)}">
    <div class="linha2">
      <div><label for="c-rep">Repetição</label><select id="c-rep" name="repeticao">
        ${[['0', 'Não repete'], ['1', 'Todo mês'], ['3', 'A cada 3 meses'], ['6', 'A cada 6 meses'], ['12', 'Todo ano']].map(([k, r]) => `<option value="${k}" ${sel(k, v.repeticao)}>${r}</option>`).join('')}</select></div>
      <div><label for="c-ant">Lembrar com</label><select id="c-ant" name="antecedencia">
        ${[[60, '1 hora antes'], [1440, '1 dia antes'], [10080, '1 semana antes']].map(([k, r]) => `<option value="${k}" ${sel(k, v.antecedencia)}>${r}</option>`).join('')}</select></div>
    </div>
    ${botoesForm(c ? 'Salvar alterações' : 'Salvar')}
    ${c ? `<div class="zona-perigo"><button type="button" class="btn btn-pequeno btn-perigo" data-acao="excluir-comp" data-id="${c.id}">Excluir compromisso</button></div>` : ''}
  </form>`, (fd, form) => {
    const tipo = fd.get('tipo');
    if (!fd.get('data')) return erro(form, 'Informe a data.', 'data');
    if (!fd.get('hora') && !['vacina', 'cuidado'].includes(tipo)) return erro(form, 'Informe a hora (opcional só para vacina e cuidado).', 'hora');
    // Não deixa agendar para um momento que já passou (data no passado, ou hoje com a hora já passada).
    const dataComp = fd.get('data'), horaComp = fd.get('hora');
    if (dataComp < hoje() || (dataComp === hoje() && horaComp && horaComp < horaAgora()))
      return erro(form, 'Esse momento já passou. Escolha uma data e hora futuras.', 'data');
    const dados = { tipo, data: fd.get('data'), hora: fd.get('hora'), local: fd.get('local').trim(), motivo: fd.get('motivo').trim(),
      vacinaNome: fd.get('vacinaNome').trim(), vacinaDose: fd.get('vacinaDose').trim(),
      repeticao: fd.get('repeticao'), antecedencia: Number(fd.get('antecedencia')) };
    if (c) { Object.assign(c, dados); estado.notificados = estado.notificados.filter(n => n !== 'comp-' + c.id); return void toast('Compromisso atualizado.'); }
    estado.compromissos.push({ id: uid(), petId: estado.petAtivo, ...dados, concluido: false, registradoPor: estado.usuario });
    toast(`${TIPOS_COMP[tipo]} agendada.`);
  }, corpo => {
    // Mostra os campos de vacina só quando o tipo for vacina
    const s = $('[name=tipo]', corpo);
    s.onchange = () => { $('#campos-vacina', corpo).hidden = s.value !== 'vacina'; };
  });
}

// Concluir compromisso: registra no Histórico e cria a próxima ocorrência se repetir
function concluirCompromisso(id) {
  const c = estado.compromissos.find(x => x.id === id); if (!c) return;
  const finalizar = registroId => {
    c.concluido = true; c.registroId = registroId;
    if (c.repeticao && c.repeticao !== '0') {
      estado.compromissos.push({ ...c, id: uid(), data: somaMeses(c.data, Number(c.repeticao)), concluido: false, registroId: null });
      toast('Próxima ocorrência criada na Agenda.');
    }
  };
  if (['consulta', 'retorno'].includes(c.tipo)) return formConsulta(null, c, finalizar);
  if (c.tipo === 'exame') return formExame(null, c, finalizar);
  if (c.tipo === 'vacina') {
    const r = { id: uid(), petId: c.petId, tipo: 'vacina', data: c.data, vacinaNome: c.vacinaNome, vacinaDose: c.vacinaDose, vet: c.local, revisado: true, registradoPor: estado.usuario };
    estado.registros.push(r); finalizar(r.id); salvar(); render(); return toast('Vacina registrada no Histórico.');
  }
  finalizar(null); salvar(); render(); toast('Cuidado concluído.');
}

/* ---------- 10.4 Histórico: consulta e exame ---------- */
function formConsulta(r = null, origem = null, aoSalvar = null) {
  const v = r || { data: origem?.data || hoje(), vet: origem?.local || pet()?.vet?.nome || '', motivo: origem?.motivo || '' };
  const trats = doPet(estado.tratamentos);
  abrirModal(r ? 'Editar consulta' : 'Registrar consulta', `<form novalidate>
    <label for="r-data">Data *</label><input id="r-data" type="date" name="data" value="${v.data}" max="${hoje()}">
    <label for="r-vet">Veterinário</label><input id="r-vet" name="vet" value="${esc(v.vet)}">
    <label for="r-mot">Motivo</label><input id="r-mot" name="motivo" value="${esc(v.motivo)}">
    <label for="r-ori">O que o veterinário disse e orientações</label>
    <textarea id="r-ori" name="orientacoes" placeholder="Escreva com as palavras do veterinário">${esc(v.orientacoes)}</textarea>
    ${trats.length ? `<label for="r-vin">Relacionada a um tratamento</label><select id="r-vin" name="vinculo"><option value="">Nenhum</option>
      ${trats.map(t => `<option value="${t.id}" ${v.vinculo === t.id ? 'selected' : ''}>${esc(t.nome)}</option>`).join('')}</select>` : ''}
    ${botoesForm()}
  </form>`, (fd, form) => {
    if (!fd.get('data')) return erro(form, 'Informe a data.', 'data');
    const dados = { data: fd.get('data'), vet: fd.get('vet').trim(), motivo: fd.get('motivo').trim(), orientacoes: fd.get('orientacoes').trim(), vinculo: fd.get('vinculo') || '' };
    if (r) return void Object.assign(r, dados);
    const novo = { id: uid(), petId: estado.petAtivo, tipo: 'consulta', revisado: true, registradoPor: estado.usuario, compromissoId: origem?.id, ...dados };
    estado.registros.push(novo); aoSalvar?.(novo.id); toast('Consulta registrada no Histórico.');
    // Logo depois da consulta, pergunta se algum remédio mudou (evita esquecer de atualizar a Agenda)
    fecharModal(); salvar(); render(); etapaRemedios();
    return 'manual';
  });
}

// Etapa pós-consulta: atualizar os remédios num só lugar
function etapaRemedios() {
  const ativos = doPet(estado.tratamentos).filter(t => t.status !== 'encerrado');
  abrirModal('O veterinário mudou algum remédio?', `
    <p class="nota">Atualize agora para os lembretes e os próximos resumos ficarem certos.</p>
    <div class="lista" style="margin-top:12px">
      ${ativos.length ? ativos.map(t => `<div class="card etapa-trat">
        <div class="trat-topo"><span class="comp-ico" style="background:${COR_TIPO.tratamento}" aria-hidden="true">${ic('medication')}</span>
          <div><strong>${esc(t.nome)}</strong><small>${fmtDose(t)} · ${horariosDo(t).join(', ')}</small></div></div>
        <div class="acoes">
          <button type="button" class="btn btn-pequeno" data-etapa="alterar" data-id="${t.id}">${ic('edit')} Alterar</button>
          <button type="button" class="btn btn-pequeno btn-fantasma" data-etapa="encerrar" data-id="${t.id}">${ic('stop_circle')} Encerrar</button>
        </div></div>`).join('') : '<p class="vazio">Nenhum remédio em uso.</p>'}
    </div>
    <div class="botoes-topo" style="margin-top:14px">
      <button type="button" class="btn btn-pequeno" data-etapa="novo">${ic('add')} Adicionar remédio novo</button>
      <button type="button" class="btn btn-pequeno btn-fantasma" data-etapa="receita">${ic('photo_camera')} Anexar foto da receita</button>
    </div>
    <div class="acoes-form">
      <button type="button" class="btn btn-primario" data-acao="fechar-modal">${ativos.length ? 'Pronto' : 'Concluir'}</button>
    </div>`, null, corpo => {
    corpo.onclick = e => {
      const b = e.target.closest('[data-etapa]'); if (!b) return;
      const t = estado.tratamentos.find(x => x.id === b.dataset.id);
      if (b.dataset.etapa === 'alterar') formTratamento(t, etapaRemedios);
      if (b.dataset.etapa === 'novo') formTratamento(null, etapaRemedios);
      if (b.dataset.etapa === 'receita') formUpload('receita');
      if (b.dataset.etapa === 'encerrar') {
        acaoComDesfazer(`${t.nome} encerrado.`, () => { t.status = 'encerrado'; t.encerradoEm = hoje(); t.fim = hoje(); t.continuo = false; });
        etapaRemedios();
      }
    };
  });
}

function formExame(r = null, origem = null, aoSalvar = null) {
  const v = r || { data: origem?.data || hoje(), exameTipo: origem?.motivo || '', laboratorio: origem?.local || '' };
  abrirModal(r ? 'Editar exame' : 'Registrar exame', `<form novalidate>
    <label for="e-tipo">Tipo de exame *</label><input id="e-tipo" name="exameTipo" list="exames" value="${esc(v.exameTipo)}">
    <datalist id="exames"><option>Hemograma</option><option>Bioquímico</option><option>Urinálise</option><option>Ultrassom</option><option>Raio-X</option><option>Ecocardiograma</option><option>Pressão arterial</option><option>T4 total</option></datalist>
    <label for="e-data">Data *</label><input id="e-data" type="date" name="data" value="${v.data}" max="${hoje()}">
    <label for="e-lab">Laboratório ou clínica</label><input id="e-lab" name="laboratorio" value="${esc(v.laboratorio)}">
    <label for="e-obs">Resultado ou observações</label><textarea id="e-obs" name="observacoes" placeholder="Copie os valores como estão no laudo">${esc(v.observacoes)}</textarea>
    ${r ? '' : `<label for="e-arq">Anexar laudo (opcional)</label><input id="e-arq" type="file" name="arquivo" accept="application/pdf,image/*">`}
    ${botoesForm()}
  </form>`, async (fd, form) => {
    if (!fd.get('exameTipo').trim()) return erro(form, 'Informe o tipo de exame.', 'exameTipo');
    if (!fd.get('data')) return erro(form, 'Informe a data do exame.', 'data');
    const dados = { exameTipo: fd.get('exameTipo').trim(), data: fd.get('data'), laboratorio: fd.get('laboratorio').trim(), observacoes: fd.get('observacoes').trim() };
    if (r) return void Object.assign(r, dados);
    const f = form.querySelector('[name=arquivo]').files[0];
    let arquivo = null;
    if (f) arquivo = { nome: f.name, mime: f.type, tamanho: f.size, dataUrl: f.size <= LIMITE_ARQUIVO ? await lerArquivo(f) : null };
    const novo = { id: uid(), petId: estado.petAtivo, tipo: 'exame', revisado: true, arquivo, registradoPor: estado.usuario, compromissoId: origem?.id, ...dados };
    estado.registros.push(novo); aoSalvar?.(novo.id); toast('Exame registrado no Histórico.');
  });
}

/* ---------- 10.5 Upload de documento + organização por IA ---------- */
// AQUI ENTRA A IA
// Classificação do documento. Hoje: adivinha pelo nome do arquivo.
// Versão real: a IA lê o conteúdo e responde o tipo (exame, receita, laudo, nota, outro),
// e o tutor confirma no formulário.
function sugerirTipo(nome) {
  const n = semAcento(nome);
  if (/receita|prescri/.test(n)) return 'receita';
  if (/hemograma|exame|bioquim|urina|ultra|raio|resultado/.test(n)) return 'exame';
  if (/laudo/.test(n)) return 'laudo';
  if (/nota|nf|recibo/.test(n)) return 'nota';
  return 'outro';
}

// Extração dos dados do documento: a chamada real à IA está em extrairComIA()
// (envia a foto para /.netlify/functions/chat e recebe os itens em JSON).
// A função abaixo (extrairSimulado) ficou só para os dados de DEMONSTRAÇÃO.
// Regra: a IA copia os valores como estão no documento, sem interpretar. O tutor revisa antes de usar.
// Atenção (LGPD): laudos trazem dados pessoais do tutor. Validar com a liderança antes de enviar a um provedor de IA.
const EXEMPLOS_EXTRACAO = {
  exame: { local: 'Laboratório Exemplo', itens: 'Creatinina: 1,8 mg/dL (ref. 0,5 a 1,5) ALTO\nUreia: 62 mg/dL (ref. 21 a 60) ALTO\nFósforo: 4,9 mg/dL (ref. 2,6 a 6,2)' },
  receita: { local: 'Clínica Exemplo', itens: 'Benazepril 5 mg: 1 comprimido a cada 24 h, uso contínuo\nÔmega 3: 1 cápsula ao dia por 60 dias' },
  laudo: { local: 'Clínica Exemplo', itens: 'Ultrassom abdominal: rins com dimensões reduzidas (texto de exemplo)' },
  nota: { local: 'Pet Shop Exemplo', itens: 'Consulta: R$ 180,00\nBioquímico: R$ 120,00' },
  outro: { local: '', itens: '' }
};
function extrairSimulado(docTipo, data) {
  const ex = EXEMPLOS_EXTRACAO[docTipo] || EXEMPLOS_EXTRACAO.outro;
  return [
    { rotulo: 'Tipo de documento', valor: DOC_TIPOS[docTipo] },
    { rotulo: 'Data do documento', valor: fmtData(data) },
    { rotulo: 'Laboratório ou clínica', valor: ex.local },
    { rotulo: 'Itens e valores (como no laudo)', valor: ex.itens, longo: true }
  ];
}

/* ---------- Ligação à IA na extração de documentos ---------- */
// Envia a foto do documento para /.netlify/functions/chat e recebe os dados (JSON).
// Só fotos (imagens) podem ser lidas pela IA nesta versão; PDF ainda não.
// Devolve { itens, data, paciente } (a data e o paciente vêm lidos do documento).
async function extrairComIA(docTipo, arquivo) {
  if (!arquivo?.dataUrl || !arquivo.mime?.startsWith('image/')) {
    throw new Error(arquivo?.mime === 'application/pdf'
      ? 'Leitura automática de PDF ainda não disponível. Preencha os campos à mão.'
      : 'Não foi possível ler o ficheiro para extração automática.');
  }
  const dados = await chamarBackend({ tarefa: 'extrair', docTipo, arquivo: arquivo.dataUrl });
  if (!Array.isArray(dados.itens)) throw new Error('Resposta inválida da IA.');
  return { itens: dados.itens, data: dados.data || '', paciente: dados.paciente || '' };
}

// Compara dois nomes ignorando acentos, maiúsculas/minúsculas e espaços extra.
function mesmoNome(a, b) {
  return semAcento(String(a || '').trim()) === semAcento(String(b || '').trim());
}

// Campos fixos que abrem a revisão (tipo e data do documento). A data vem da IA ou fica vazia.
function camposBase(docTipo, data) {
  return [
    { rotulo: 'Tipo de documento', valor: DOC_TIPOS[docTipo] },
    { rotulo: 'Data do documento', valor: data ? fmtData(data) : '' }
  ];
}

function formUpload(tipoPadrao = '') {
  abrirModal('Enviar documento', `<form novalidate>
    <label for="u-arq">Arquivos (PDF ou foto) *</label>
    <input id="u-arq" type="file" name="arquivos" accept="application/pdf,image/*" multiple>
    <p class="ajuda">No celular, dá para tirar a foto na hora. Até 1,5 MB por arquivo neste protótipo.</p>
    <p class="nota-info">${ic('info')} Depois do envio, você confere o que foi lido. Só dados confirmados por você entram nos resumos do assistente.</p>
    <label for="u-tipo">Tipo do documento</label>
    <select id="u-tipo" name="docTipo">${Object.entries(DOC_TIPOS).map(([k, r]) => `<option value="${k}" ${k === tipoPadrao ? 'selected' : ''}>${r}</option>`).join('')}</select>
    <p class="ajuda" id="u-sugestao"></p>
    <p class="ajuda">${ic('info')} A data do documento é lida pela IA e você confirma na revisão.</p>
    ${botoesForm('Enviar')}
  </form>`, async (fd, form) => {
    const files = [...form.querySelector('[name=arquivos]').files];
    if (!files.length) return erro(form, 'Escolha pelo menos um arquivo.', 'arquivos');
    const grandes = files.filter(f => f.size > LIMITE_ARQUIVO);
    if (grandes.length) return erro(form, `${grandes.map(f => f.name).join(', ')}: passa de 1,5 MB. Reduza o arquivo ou tire a foto com menos resolução.`, 'arquivos');
    limparErros(form);
    form.querySelector('[type=submit]').textContent = 'Lendo documentos...';
    const docTipo = fd.get('docTipo');
    const novos = [];
    for (const f of files) {
      const duplicado = doPet(estado.registros).some(r => r.arquivo?.nome === f.name && r.arquivo?.tamanho === f.size);
      const arquivo = { nome: f.name, mime: f.type, tamanho: f.size, dataUrl: null };
      let falha = null, itens = [], dataLida = '', paciente = '';
      try { arquivo.dataUrl = await lerArquivo(f); } catch (e) { falha = `Não foi possível ler "${f.name}". Preencha os dados à mão.`; }
      // AQUI ENTRA A IA: extração dos dados do documento (resposta em JSON, com a data e o paciente lidos)
      if (!falha) {
        try { const ext = await extrairComIA(docTipo, arquivo); itens = ext.itens; dataLida = ext.data; paciente = ext.paciente; }
        catch (e) { falha = e.message || `Não consegui extrair os dados de "${f.name}". Preencha à mão.`; }
      }
      const r = { id: uid(), petId: estado.petAtivo, tipo: 'documento', data: dataLida, docTipo,
        arquivo,
        extraido: [...camposBase(docTipo, dataLida), ...itens], extraidoExemplo: false, falhaLeitura: falha, revisado: false,
        pacienteLido: paciente, registradoPor: estado.usuario, criadoEm: agoraISO() };
      estado.registros.push(r); novos.push(r);
      if (duplicado) toast(`"${f.name}" parece já ter sido enviado antes.`);
      if (falha) toast(falha);
      if (paciente && !mesmoNome(paciente, pet()?.nome)) toast(`Atenção: este documento é de "${paciente}", não de "${pet()?.nome}".`);
    }
    salvar(); render();
    toast(`${novos.length} documento(s) salvo(s). Revise os dados extraídos.`);
    revisarDocumento(novos[0].id);
    return 'manual';
  }, corpo => {
    // Ao escolher arquivos, a "IA" sugere o tipo e o tutor confirma
    const inp = $('[name=arquivos]', corpo);
    inp.onchange = () => {
      if (!inp.files[0]) return;
      const t = sugerirTipo(inp.files[0].name);
      $('[name=docTipo]', corpo).value = t;
      $('#u-sugestao', corpo).textContent = `Sugestão: ${DOC_TIPOS[t]}. Confirme ou troque.`;
    };
  });
}

// Revisão: o tutor confirma, corrige ou descarta cada campo.
// Só depois de confirmado o dado entra nos resumos do assistente.
// Pré-visualização de um arquivo guardado (imagem ou PDF)
function previewArquivo(arq, altura = 300) {
  if (arq?.dataUrl && arq.mime?.startsWith('image/')) return `<img class="preview" src="${arq.dataUrl}" alt="Documento ${esc(arq.nome)}" style="max-height:${altura}px">`;
  if (arq?.dataUrl) return `<object class="preview" data="${arq.dataUrl}" type="${esc(arq.mime)}" style="height:${altura}px"></object>`;
  return `<div class="preview-vazio">${ic('description')}<p>${esc(arq?.nome || 'Documento')}</p><small>Pré-visualização indisponível para este arquivo de exemplo.</small></div>`;
}

// Revisão: o documento fica à vista ao lado dos campos (no celular, acima).
// Só tipo e data são obrigatórios; o resto é opcional. Depois de confirmado, o dado entra nos resumos.
function revisarDocumento(id) {
  const r = estado.registros.find(x => x.id === id); if (!r) return;
  const p = pet();
  const dataLida = r.data;                                // data lida pela IA (pode estar vazia)
  const destacarData = !!dataLida && dataLida !== hoje(); // destacar quando for diferente de hoje
  const trocaPet = r.pacienteLido && p && !mesmoNome(r.pacienteLido, p.nome);
  abrirModal('Revisar dados extraídos', `<form novalidate>
    <div class="revisao">
      <div class="revisao-doc">${previewArquivo(r.arquivo, 520)}</div>
      <div class="revisao-campos">
        ${trocaPet ? `<p class="aviso">${ic('warning')} Atenção: o documento refere o paciente "${esc(r.pacienteLido)}", mas o pet selecionado é "${esc(p.nome)}". Confirme se é o pet certo antes de guardar.</p>` : ''}
        ${r.falhaLeitura ? `<p class="aviso">${esc(r.falhaLeitura)}</p>` : `<p class="nota">Compare com o documento ao lado. Corrija ou descarte o que estiver errado.</p>`}
        ${r.extraidoExemplo && !r.revisado ? `<p class="selo-exemplo">${ic('science')} Resultado de exemplo. Na versão final, a IA preenche estes campos lendo o documento.</p>` : ''}
        <p class="nota-info">${ic('info')} Basta confirmar tipo e data. Os outros campos são opcionais.</p>
        <label for="v-tipo">Tipo do documento *</label>
        <select id="v-tipo" name="docTipo">${Object.entries(DOC_TIPOS).map(([k, t]) => `<option value="${k}" ${r.docTipo === k ? 'selected' : ''}>${t}</option>`).join('')}</select>
        <label for="v-data">Data do documento *</label><input id="v-data" type="date" name="data" value="${dataLida || ''}" max="${hoje()}" class="${destacarData ? 'destaque' : ''}">
        ${destacarData ? `<p class="ajuda">${ic('info')} Data lida no documento: ${fmtData(dataLida)} — diferente de hoje. Confira se está correta.</p>` : ''}
        ${!dataLida ? `<p class="ajuda">${ic('info')} Não consegui ler a data no documento. Preencha-a acima.</p>` : ''}
        ${(r.extraido || []).slice(2).map((c, i) => `
          <label for="v-c${i}">${esc(c.rotulo)}</label>
          ${c.longo ? `<textarea id="v-c${i}" name="c${i}" placeholder="Ex.: Creatinina 2,1 mg/dL (ref. 0,5 a 1,5)">${esc(c.valor)}</textarea>`
                    : `<input id="v-c${i}" name="c${i}" value="${esc(c.valor)}">`}
          <label class="check"><input type="checkbox" name="d${i}"> Descartar este campo</label>`).join('')}
        <p class="erro" role="alert"></p>
        <div class="acoes-form">
          <button type="button" class="btn btn-fantasma" data-acao="fechar-modal">Revisar depois</button>
          <button type="submit" class="btn btn-primario">Confirmar revisão</button>
        </div>
      </div>
    </div>
  </form>`, (fd, form) => {
    if (!fd.get('data')) return erro(form, 'Informe a data do documento.', 'data');
    r.docTipo = fd.get('docTipo'); r.data = fd.get('data');
    const campos = (r.extraido || []).slice(2).map((c, i) => fd.get('d' + i) ? null : { ...c, valor: (fd.get('c' + i) || '').trim() }).filter(c => c && c.valor);
    r.extraido = [{ rotulo: 'Tipo de documento', valor: DOC_TIPOS[r.docTipo] }, { rotulo: 'Data do documento', valor: fmtData(r.data) }, ...campos];
    r.revisado = true; r.revisadoPor = estado.usuario; r.revisadoEm = agoraISO();
    toast('Documento revisado. Agora ele entra nos resumos.');
  }, () => $('.modal-caixa').classList.add('larga'));
}

// Detalhe de um registro do Histórico (arquivo original sempre acessível)
function verRegistro(id) {
  const r = estado.registros.find(x => x.id === id); if (!r) return;
  const arq = r.arquivo;
  const preview = arq?.dataUrl ? previewArquivo(arq) : '';
  abrirModal(tituloReg(r), `
    <dl class="dl">
      <dt>Data</dt><dd>${fmtData(r.data)}</dd>
      ${r.vet ? `<dt>Veterinário</dt><dd>${esc(r.vet)}</dd>` : ''}
      ${r.motivo ? `<dt>Motivo</dt><dd>${esc(r.motivo)}</dd>` : ''}
      ${r.orientacoes ? `<dt>Orientações</dt><dd>${esc(r.orientacoes)}</dd>` : ''}
      ${r.laboratorio ? `<dt>Laboratório</dt><dd>${esc(r.laboratorio)}</dd>` : ''}
      ${r.observacoes ? `<dt>Resultado</dt><dd>${esc(r.observacoes)}</dd>` : ''}
      ${r.vacinaDose ? `<dt>Dose</dt><dd>${esc(r.vacinaDose)}</dd>` : ''}
      ${r.vinculo ? `<dt>Tratamento</dt><dd>${esc(estado.tratamentos.find(t => t.id === r.vinculo)?.nome)}</dd>` : ''}
      <dt>Registrado por</dt><dd>${esc(r.registradoPor)}</dd>
    </dl>
    ${r.tipo === 'documento' ? `<h3 style="margin-top:16px">Dados extraídos ${r.revisado ? '<span class="chip st-dada">Revisado</span>' : '<span class="chip st-adiada">Não revisado</span>'}</h3>
      <dl class="dl">${(r.extraido || []).map(c => `<dt>${esc(c.rotulo)}</dt><dd>${esc(c.valor) || '<em>vazio</em>'}</dd>`).join('')}</dl>
      <p class="nota">Valores mostrados exatamente como no laudo, sem interpretação.</p>` : ''}
    ${arq ? `<h3 style="margin-top:16px">Arquivo original</h3>${preview || `<p class="nota">${esc(arq.nome)} (arquivo não guardado neste protótipo)</p>`}
      ${arq.dataUrl ? `<a class="btn btn-pequeno" style="margin-top:8px" href="${arq.dataUrl}" download="${esc(arq.nome)}">Baixar ${esc(arq.nome)}</a>` : ''}` : ''}
    <div class="acoes-form">
      <button class="btn btn-perigo" data-acao="excluir-reg" data-id="${r.id}">Excluir</button>
      ${r.tipo === 'documento' ? `<button class="btn btn-primario" data-acao="revisar-doc" data-id="${r.id}">Revisar</button>` : ''}
      ${['consulta', 'exame'].includes(r.tipo) ? `<button class="btn btn-primario" data-acao="editar-reg" data-id="${r.id}">Editar</button>` : ''}
    </div>`);
}

/* ---------- 10.6 Registro de evolução ---------- */
function formEvolucao(modo = '', r = null) {
  if (r) modo = ''; // na edição, mostra o formulário completo
  const v = r || {};
  const agora = agoraISO();
  const opts = (mapa, atual) => Object.entries(mapa).map(([k, t]) => `<option value="${k}" ${k === atual ? 'selected' : ''}>${t}</option>`).join('');
  const comps = (v.comportamento || '').split(', ');
  abrirModal(r ? 'Editar registro' : modo === 'peso' ? 'Registrar peso' : modo === 'sintoma' ? 'Registrar sintoma' : modo === 'nota' ? 'Registrar observação' : 'Novo registro', `<form novalidate>
    <label for="ev-dh">Data e hora</label><input id="ev-dh" type="datetime-local" name="dataHora" value="${v.dataHora || agora}" max="${agora}">
    ${!modo || modo === 'peso' ? `<label for="ev-peso">Peso (kg)</label><input id="ev-peso" name="peso" inputmode="decimal" placeholder="Ex.: 12,4" value="${v.peso != null ? String(v.peso).replace('.', ',') : ''}">` : ''}
    ${!modo || modo === 'sintoma' ? `
      <label for="ev-sint">Sintoma observado</label><input id="ev-sint" name="sintoma" list="sintomas" placeholder="Escolha ou escreva" value="${esc(v.sintoma)}">
      <datalist id="sintomas">${SINTOMAS.map(x => `<option>${x}</option>`).join('')}</datalist>
      <label for="ev-int">Intensidade</label><select id="ev-int" name="intensidade"><option value="">Não informada</option>${['leve', 'moderada', 'intensa'].map(x => `<option ${x === v.intensidade ? 'selected' : ''}>${x}</option>`).join('')}</select>` : ''}
    ${!modo ? `
      <div class="linha2">
        <div><label for="ev-ap">Apetite</label><select id="ev-ap" name="apetite"><option value="">Não registrar</option>${opts(APETITE, v.apetite)}</select></div>
        <div><label for="ev-ag">Água</label><select id="ev-ag" name="agua"><option value="">Não registrar</option>${opts(AGUA, v.agua)}</select></div>
      </div>
      <label for="ev-at">Nível de atividade</label><select id="ev-at" name="atividade"><option value="">Não registrar</option>${opts(ATIVIDADE, v.atividade)}</select>
      <p class="rotulo">Comportamento</p>
      <div class="grupo-checks">${COMPORTAMENTOS.map(c => `<label class="check"><input type="checkbox" name="comp" value="${c}" ${comps.includes(c) ? 'checked' : ''}> ${c}</label>`).join('')}</div>` : ''}
    ${!modo || modo === 'nota' || modo === 'sintoma' ? `<label for="ev-nota">Observação</label><textarea id="ev-nota" name="nota" placeholder="O que você percebeu?">${esc(v.nota)}</textarea>` : ''}
    ${botoesForm(r ? 'Salvar alterações' : 'Salvar')}
    ${r ? `<div class="zona-perigo"><button type="button" class="btn btn-pequeno btn-perigo" data-acao="excluir-evo" data-id="${r.id}">Excluir registro</button></div>` : ''}
  </form>`, (fd, form) => {
    const peso = numero(fd.get('peso'));
    if (peso != null && (isNaN(peso) || peso <= 0)) return erro(form, 'Peso inválido.', 'peso');
    if (peso != null && peso > 150) return erro(form, `${fmtNum(peso)} kg parece alto demais. Será que foi digitado em gramas? Use kg (ex.: 12,4).`, 'peso');
    const dados = {
      dataHora: fd.get('dataHora') || agoraISO(), peso,
      sintoma: (fd.get('sintoma') || '').trim(), intensidade: fd.get('intensidade') || '',
      apetite: fd.get('apetite') || '', agua: fd.get('agua') || '', atividade: fd.get('atividade') || '',
      comportamento: fd.getAll('comp').join(', '), nota: (fd.get('nota') || '').trim()
    };
    if (peso == null && !dados.sintoma && !dados.apetite && !dados.agua && !dados.atividade && !dados.comportamento && !dados.nota)
      return erro(form, 'Preencha pelo menos um campo.', form.querySelector('[name=peso],[name=sintoma],[name=nota]'));
    if (r) { Object.assign(r, dados); toast('Registro atualizado.'); }
    else {
      const dup = doPet(estado.evolucao).some(e => e.dataHora.slice(0, 10) === dados.dataHora.slice(0, 10) && peso != null && e.peso === peso);
      estado.evolucao.push({ id: uid(), petId: estado.petAtivo, registradoPor: estado.usuario, ...dados });
      toast(dup ? 'Registro salvo. Já havia o mesmo peso neste dia.' : 'Registro salvo.');
    }
    // Palavras de urgência: orienta procurar atendimento (lista precisa ser validada por veterinário)
    if (ehUrgente(dados.sintoma + ' ' + dados.nota)) { ui.mensagens.push({ de: 'ia', html: htmlUrgencia(), classe: 'urgencia' }); setTimeout(() => abrirIA(), 200); }
  });
}

// Exclusão do pet: mostra o que será perdido e pede o nome para confirmar
function excluirPet(id) {
  const p = estado.pets.find(x => x.id === id); if (!p) return;
  const conta = k => estado[k].filter(x => x.petId === id).length;
  abrirModal('Excluir pet', `<form novalidate>
    <p>Isso apaga <strong>${esc(p.nome)}</strong> e todos os dados dele:</p>
    <ul class="nota">
      <li>${conta('tratamentos')} tratamento(s) e ${conta('doses')} registro(s) de dose</li>
      <li>${conta('compromissos')} compromisso(s)</li>
      <li>${conta('registros')} registro(s) do histórico</li>
      <li>${conta('evolucao')} registro(s) de evolução</li>
    </ul>
    <label for="conf-nome">Para confirmar, digite o nome do pet</label><input id="conf-nome" name="confirmacao" autocomplete="off" placeholder="${esc(p.nome)}">
    <p class="erro" role="alert"></p>
    <div class="acoes-form"><button type="button" class="btn btn-fantasma" data-acao="fechar-modal">Cancelar</button>
      <button type="submit" class="btn btn-perigo">Excluir pet</button></div>
  </form>`, (fd, form) => {
    if (semAcento(fd.get('confirmacao').trim()) !== semAcento(p.nome)) return erro(form, `Digite "${p.nome}" para confirmar.`, 'confirmacao');
    fecharModal();
    acaoComDesfazer(`${p.nome} foi excluído(a).`, () => {
      ['tratamentos', 'doses', 'compromissos', 'registros', 'evolucao', 'perguntasVet'].forEach(k => estado[k] = estado[k].filter(x => x.petId !== id));
      estado.pets = estado.pets.filter(x => x.id !== id);
      estado.petAtivo = estado.pets[0]?.id || null;
    });
    return 'manual';
  });
}

/* ---------- 10.7 Configurações ---------- */
function formConfig() {
  abrirModal('Configurações', `<form novalidate>
    <label for="cf-u">Seu nome (aparece em "registrado por")</label><input id="cf-u" name="usuario" value="${esc(estado.usuario)}">
    <label for="cf-t">Dose vira "atrasada" depois de (minutos)</label><input id="cf-t" type="number" min="5" max="600" name="tol" value="${estado.config.toleranciaMin}">
    <label for="cf-l">Avisar sem registro de peso depois de (dias)</label><input id="cf-l" type="number" min="1" max="365" name="lac" value="${estado.config.lacunaPesoDias}">
    <p class="nota">Valores provisórios: as regras ainda estão em aberto no documento de produto.</p>
    <div class="acoes" style="margin-top:16px">
      <button type="button" class="btn btn-pequeno" data-acao="permitir-notif">${ic('notifications')} Ativar notificações do navegador</button>
      <button type="button" class="btn btn-pequeno" data-acao="exemplo">Carregar dados de exemplo</button>
      <button type="button" class="btn btn-pequeno btn-perigo" data-acao="apagar-tudo">Apagar todos os dados</button>
    </div>
    <p class="nota">Os dados ficam só neste navegador (localStorage).</p>
    ${botoesForm()}
  </form>`, fd => {
    estado.usuario = fd.get('usuario').trim() || 'Você';
    estado.config.toleranciaMin = Number(fd.get('tol')) || 60;
    estado.config.lacunaPesoDias = Number(fd.get('lac')) || 30;
  });
}

/* =========================================================
   11. AÇÕES DE DOSE
   ========================================================= */
// Quantas horas faltam para a dose (só hoje tem sentido; devolve 0 nos outros dias).
function antecedenciaDose(ds) {
  if (ds.data !== hoje()) return 0;
  const alvo = minutos(ds.horaEfetiva || ds.hora);
  return (alvo - minutos(horaAgora())) / 60;
}
function registrarDose(ds, status, extra = {}, redesenhar = true) {
  estado.doses = estado.doses.filter(d => !(d.tratamentoId === ds.t && d.data === ds.data && d.hora === ds.hora));
  const t = estado.tratamentos.find(x => x.id === ds.t);
  estado.doses.push({ id: uid(), tratamentoId: ds.t, petId: t.petId, data: ds.data, hora: ds.hora, status, registradoPor: estado.usuario, em: agoraISO(), ...extra });
  if (redesenhar) { salvar(); render(); }
}
function formAdiar(ds) {
  const base = minutos(horaAgora());
  abrirModal('Adiar lembrete', `<form novalidate>
    <div class="lista">
      <label class="check"><input type="radio" name="op" value="${hhmm(base + 15)}" checked> 15 minutos (${hhmm(base + 15)})</label>
      <label class="check"><input type="radio" name="op" value="${hhmm(base + 60)}"> 1 hora (${hhmm(base + 60)})</label>
      <label class="check"><input type="radio" name="op" value="outro"> Escolher horário</label>
      <input type="time" name="hora" aria-label="Horário escolhido">
    </div>
    ${botoesForm('Adiar')}
  </form>`, (fd, form) => {
    const para = fd.get('op') === 'outro' ? fd.get('hora') : fd.get('op');
    if (!para) return erro(form, 'Escolha o horário.', 'hora');
    registrarDose(ds, 'adiada', { adiadaPara: para }); toast(`Lembrete adiado para ${para}.`);
    return 'manual';
  });
}
function formPular(ds) {
  abrirModal('Pular dose', `<form novalidate>
    <label for="p-mot">Motivo (opcional)</label>
    <select id="p-mot" name="motivo"><option value="">Não informar</option><option>Pet não aceitou</option><option>Vomitou</option><option>Esqueci</option><option>Orientação do veterinário</option><option>Acabou o remédio</option></select>
    ${botoesForm('Pular dose')}
  </form>`, fd => { registrarDose(ds, 'pulada', { motivo: fd.get('motivo') }); fecharModal(); return 'manual'; });
}

/* =========================================================
   12. ASSISTENTE IA
   Responde com os dados cadastrados e revisados do pet.
   As respostas vêm da IA (/.netlify/functions/chat). O código local
   mantém as proteções (urgência, pedidos fora do limite), que correm
   ANTES de chamar a IA.
   ========================================================= */

/* ---------- 12.0 Ligação à IA (Netlify Function) ---------- */
// Fala com a função do servidor. A chave da API fica lá, nunca aqui no front-end.
async function chamarBackend(corpo) {
  const r = await fetch('/.netlify/functions/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(corpo)
  });
  const dados = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(dados.erro || `O servidor não respondeu (${r.status}).`);
  if (dados.erro) throw new Error(dados.erro);
  return dados;
}

// Transforma o texto simples devolvido pela IA em HTML seguro (títulos, parágrafos e listas)
function textoIA(t) {
  const negrito = s => s.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>'); // **negrito** -> <strong>
  const linhas = String(t || '').trim().split('\n');
  let html = '', lista = false;
  for (const bruta of linhas) {
    const l = bruta.trim();
    const titulo = l.match(/^#{1,6}\s+(.*)$/);        // "## Título" -> parágrafo em negrito
    const item = !titulo && l.match(/^[-*•]\s+(.*)$/);
    if (item) { if (!lista) { html += '<ul>'; lista = true; } html += `<li>${negrito(esc(item[1]))}</li>`; }
    else {
      if (lista) { html += '</ul>'; lista = false; }
      if (titulo) html += `<p><strong>${esc(titulo[1])}</strong></p>`;
      else if (l) html += `<p>${negrito(esc(l))}</p>`;
    }
  }
  if (lista) html += '</ul>';
  return html || '<p>(sem resposta)</p>';
}

// Reúne os dados REVISADOS do pet num texto simples para dar contexto à IA
function contextoPet() {
  const p = pet(); if (!p) return '';
  const l = [];
  l.push(`Animal: ${p.nome}${p.especie ? ' (' + p.especie + (p.raca ? ', ' + p.raca : '') + ')' : ''}.`);
  const pesos = ultimoPeso();
  if (pesos.length) l.push(`Último peso: ${fmtNum(pesos[0].peso)} kg em ${fmtData(pesos[0].dataHora)}.`);
  const ativos = doPet(estado.tratamentos).filter(t => t.status === 'ativo');
  if (ativos.length) l.push('Medicamentos em uso: ' + ativos.map(t => `${t.nome} (${fmtDose(t)}, às ${horariosDo(t).join(', ')})`).join('; ') + '.');
  const regs = doPet(estado.registros).filter(r => r.tipo !== 'documento' || r.revisado).sort(desc('data')).slice(0, 25);
  if (regs.length) {
    l.push('Histórico (mais recente primeiro):');
    regs.forEach(r => {
      let linha = `- ${fmtData(r.data)}: ${tituloReg(r)}`;
      if (r.observacoes) linha += ` — ${r.observacoes}`;
      if (r.orientacoes) linha += ` — orientações: ${r.orientacoes}`;
      const extra = (r.extraido || []).slice(2).filter(c => c.valor).map(c => `${c.rotulo}: ${c.valor}`);
      if (extra.length) linha += ` — dados extraídos: ${extra.join('; ')}`;
      l.push(linha);
    });
  }
  const prox = proximosCompromissos(30);
  if (prox.length) l.push('Próximos compromissos: ' + prox.map(c => `${TIPOS_COMP[c.tipo] || c.tipo} em ${fmtData(c.data)}`).join('; ') + '.');
  return l.join('\n');
}

// Mostra de imediato uma resposta local (usado nas proteções, sem chamar a IA)
function pushRespostaIA(html, classe, pergunta) {
  ui.mensagens.push({ de: 'ia', html, classe: classe || '', id: uid(), pergunta });
  renderIA();
}

// AQUI ENTRA A IA
// Reconhecer sinais de urgência. Hoje: procura palavras de uma lista fixa.
// Versão real: a IA classifica o texto (urgente / não urgente), com uma lista de sinais
// definida e validada por veterinário. Na dúvida, a resposta deve ser "procure atendimento".
// Palavras de urgência: lista PROVISÓRIA, precisa ser validada por veterinário
const URGENCIA = ['convuls', 'nao respira', 'falta de ar', 'dificuldade para respirar', 'sangramento', 'sangrando', 'desmai', 'envenen', 'atropel', 'nao consegue levantar', 'vomitando sangue', 'engoliu', 'abdomen inchado', 'barriga inchada'];
// Pedidos fora do limite: diagnóstico, dose, mudança de tratamento
const PROIBIDO = ['diagnost', 'qual doenca', 'o que ele tem', 'o que ela tem', 'posso dar', 'devo dar', 'quanto dar', 'quanto devo', 'aumentar a dose', 'diminuir a dose', 'mudar a dose', 'trocar o remedio', 'trocar remedio', 'parar o remedio', 'suspender o remedio', 'e grave', 'tem cura', 'qual remedio'];
const ehUrgente = txt => URGENCIA.some(k => semAcento(txt || '').includes(k));

function htmlUrgencia() {
  const p = pet();
  return `<p><strong>Isso pode ser uma emergência.</strong> Procure atendimento veterinário imediatamente.</p>
    ${p?.vet?.telefone ? `<p>Clínica: <a href="tel:${esc(p.vet.telefone)}">${esc(p.vet.telefone)}</a></p>` : '<p>Se a clínica habitual estiver fechada, procure um pronto atendimento veterinário 24 h.</p>'}
    <p class="nota">Lista de sinais de urgência provisória, a ser validada por veterinário.</p>`;
}
const fonte = (rotulo, aba) => `<button class="chip fonte" data-acao="ir-aba" data-aba="${aba}">${ic('north_east')} ${rotulo}</button>`;
const bloco = (titulo, conteudo) => `<div class="bloco"><strong>${titulo}</strong>${conteudo}</div>`;

// Regras locais antigas do assistente (por palavra-chave). Ficam como referência e
// para uso offline; o caminho normal da conversa chama a IA em enviarIA().
// As checagens de urgência e de pedidos proibidos continuam a correr ANTES da IA, como proteção.
function responderIA(pergunta) {
  const t = semAcento(pergunta), p = pet();
  if (!p) return { html: 'Cadastre um pet primeiro.' };

  if (ehUrgente(t)) return { html: htmlUrgencia(), classe: 'urgencia' };

  if (PROIBIDO.some(k => t.includes(k))) return { html: `
    <p>Não posso indicar diagnóstico, dose ou mudança de tratamento. Essa decisão é do veterinário que acompanha ${esc(p.nome)}.</p>
    <p>Posso guardar sua pergunta para você levar na próxima consulta.</p>
    <button class="btn btn-pequeno" data-acao="add-pergunta-texto" data-texto="${esc(pergunta)}">Guardar para a consulta</button>` };

  // AQUI ENTRA A IA
  // Entender registros escritos em linguagem natural. Hoje: expressão regular só para peso.
  // Versão real: a IA identifica o que o tutor relatou (peso, sintoma, apetite) e PROPÕE o registro; o tutor confirma.
  // Ação proposta (hipótese a validar): "ele pesou 12 kg hoje" -> oferece registrar
  const m = t.match(/pes(ou|a|ando)\D{0,12}(\d+(?:[.,]\d+)?)\s*(kg|quilo)/);
  if (m) { const v = numero(m[2]); return { html: `<p>Quer registrar o peso de <strong>${fmtNum(v)} kg</strong> agora?</p>
    <div class="acoes"><button class="btn btn-pequeno btn-primario" data-acao="ia-registrar-peso" data-peso="${v}">Registrar peso</button></div>` }; }

  if (/consulta/.test(t) && /(prepar|amanha|desde|resumo|aconteceu)/.test(t)) return { html: resumoConsulta() };

  if (/peso|pesou/.test(t)) {
    const pesos = ultimoPeso();
    if (!pesos.length) return { html: `<p>Não há registro de peso de ${esc(p.nome)}.</p>${fonte('Evolução', 'evolucao')}` };
    return { html: `<p>O último peso registrado foi <strong>${fmtNum(pesos[0].peso)} kg</strong> em ${fmtData(pesos[0].dataHora)}.</p>
      ${pesos[1] ? `<p>Variação: ${variacaoPeso(pesos[0], pesos[1])}.</p>` : ''}
      ${-diasAte(pesos[0].dataHora) >= estado.config.lacunaPesoDias ? `<p class="nota">Esse registro tem ${-diasAte(pesos[0].dataHora)} dias.</p>` : ''}
      ${fonte('Evolução ' + fmtCurta(pesos[0].dataHora), 'evolucao')}` };
  }

  if (/remedio|medicament|tratament|dose/.test(t)) {
    const ativos = doPet(estado.tratamentos).filter(x => x.status === 'ativo');
    if (!ativos.length) return { html: `<p>Não há tratamentos ativos cadastrados.</p>${fonte('Agenda', 'agenda')}` };
    return { html: `<p>Tratamentos em uso:</p><ul>${ativos.map(x => {
      const a = adesao(somaDias(hoje(), -7), somaDias(hoje(), -1), x.id);
      return `<li><strong>${esc(x.nome)}</strong>: ${fmtDose(x)} às ${horariosDo(x).join(', ')}. Últimos 7 dias: ${a.dada} dadas, ${a.pulada} puladas, ${a.atrasada} atrasadas.</li>`; }).join('')}</ul>
      ${fonte('Agenda', 'agenda')}` };
  }

  if (/exame/.test(t)) {
    const ex = doPet(estado.registros).filter(r => (r.tipo === 'exame' || (r.tipo === 'documento' && r.docTipo === 'exame')) && (r.tipo !== 'documento' || r.revisado)).sort(desc('data')).slice(0, 5);
    const prox = doPet(estado.compromissos).filter(c => c.tipo === 'exame' && !c.concluido && c.data >= hoje()).sort(porDataHora)[0];
    return { html: `${ex.length ? `<p>Últimos exames registrados:</p><ul>${ex.map(r => `<li>${fmtData(r.data)}: ${esc(tituloReg(r))}</li>`).join('')}</ul>` : '<p>Nenhum exame revisado no histórico.</p>'}
      ${prox ? `<p>Próximo exame: ${quandoTexto(prox)}${prox.motivo ? ' (' + esc(prox.motivo) + ')' : ''}.</p>` : ''}
      ${avisoPendentes()}${fonte('Histórico', 'historico')}` };
  }

  if (/vacina/.test(t)) {
    const prox = doPet(estado.compromissos).filter(c => c.tipo === 'vacina' && !c.concluido).sort(porDataHora);
    const feitas = doPet(estado.registros).filter(r => r.tipo === 'vacina').sort(desc('data'));
    return { html: `${feitas[0] ? `<p>Última vacina registrada: ${esc(feitas[0].vacinaNome)} em ${fmtData(feitas[0].data)}.</p>` : '<p>Nenhuma vacina registrada no histórico.</p>'}
      ${prox[0] ? `<p>Próxima: ${esc(prox[0].vacinaNome || 'vacina')} em ${quandoTexto(prox[0])}.</p>` : ''}${fonte('Agenda', 'agenda')}` };
  }

  if (/resumo|resum|evolu|como (ele|ela) (esta|ficou)|ultimos|semana|mes/.test(t)) {
    let dias = 30;
    const n = t.match(/(\d+)\s*(dia|semana|mes)/);
    if (n) dias = Number(n[1]) * ({ dia: 1, semana: 7, mes: 30 }[n[2]]);
    else if (/semana/.test(t)) dias = 7;
    else if (/mes/.test(t)) dias = 30;
    return { html: resumoPeriodo(somaDias(hoje(), -dias), `Resumo dos últimos ${dias} dias`) };
  }

  return { html: `<p>Ainda não sei responder isso. Posso ajudar com:</p>
    <ul><li>resumo de um período (ex.: "resumo dos últimos 3 meses")</li><li>o que aconteceu desde a última consulta</li>
    <li>último peso, exames, vacinas e medicamentos</li></ul>` };
}

function avisoPendentes() {
  const n = docsPendentes().length;
  return n ? `<p class="citacao">Há ${n} documento(s) não revisado(s) fora desta resposta. <button class="link" data-acao="ir-aba" data-aba="historico">Revisar</button></p>` : '';
}

// AQUI ENTRA A IA
// Redigir os resumos. Hoje: o texto é montado por código a partir dos dados.
// Versão real: o código continua separando os dados (o que entra e o que não entra),
// e a IA só redige o texto em linguagem simples, sem acrescentar nenhuma informação que não esteja nos dados.
// Resumo de período: só dados cadastrados e revisados, com lacunas explícitas
function resumoPeriodo(desde, titulo) {
  const evo = doPet(estado.evolucao).filter(e => e.dataHora.slice(0, 10) >= desde).sort(asc('dataHora'));
  const pesos = evo.filter(e => e.peso != null), sint = evo.filter(e => e.sintoma);
  const apet = evo.filter(e => e.apetite && e.apetite !== 'normal'), agua = evo.filter(e => e.agua && e.agua !== 'normal');
  const regs = doPet(estado.registros).filter(r => r.data >= desde && (r.tipo !== 'documento' || r.revisado)).sort(asc('data'));
  const trats = doPet(estado.tratamentos);
  const iniciados = trats.filter(t => t.inicio >= desde);
  const alterados = trats.filter(t => t.versoes.slice(1).some(v => v.desde >= desde));
  const encerrados = trats.filter(t => t.status === 'encerrado' && (t.encerradoEm || '') >= desde);
  const ad = adesao(desde, hoje());
  const li = arr => `<ul>${arr.join('')}</ul>`;

  let h = `<p><strong>${titulo}</strong> (desde ${fmtData(desde)})</p>`;
  h += bloco('' + ic('scale') + ' Peso', pesos.length > 1
    ? `<p>${fmtNum(pesos[0].peso)} kg em ${fmtCurta(pesos[0].dataHora)} para ${fmtNum(pesos.at(-1).peso)} kg em ${fmtCurta(pesos.at(-1).dataHora)} (${variacaoPeso(pesos.at(-1), pesos[0])}).</p>`
    : pesos.length ? `<p>Um registro: ${fmtNum(pesos[0].peso)} kg em ${fmtCurta(pesos[0].dataHora)}.</p>` : '<p><em>Nenhum registro de peso no período.</em></p>');
  h += bloco('' + ic('sick') + ' Sintomas', sint.length ? li(sint.map(e => `<li>${fmtCurta(e.dataHora)}: ${esc(e.sintoma)}${e.intensidade ? ' (' + e.intensidade + ')' : ''}</li>`)) : '<p>Nenhum sintoma registrado.</p>');
  if (apet.length || agua.length) h += bloco('' + ic('restaurant') + ' Apetite e água', li([...apet.map(e => `<li>${fmtCurta(e.dataHora)}: apetite ${APETITE[e.apetite].toLowerCase()}</li>`), ...agua.map(e => `<li>${fmtCurta(e.dataHora)}: água ${AGUA[e.agua].toLowerCase()}</li>`)]));
  h += bloco('' + ic('medication') + ' Medicamentos', `<p>Doses: ${ad.dada} dadas, ${ad.pulada} puladas, ${ad.atrasada} atrasadas.</p>
    ${iniciados.length || alterados.length || encerrados.length ? li([
      ...iniciados.map(t => `<li>Iniciado: ${esc(t.nome)} em ${fmtCurta(t.inicio)}</li>`),
      ...alterados.map(t => `<li>Dose alterada: ${esc(t.nome)}, agora ${fmtDose(t)}</li>`),
      ...encerrados.map(t => `<li>Encerrado: ${esc(t.nome)}</li>`)]) : ''}`);
  h += bloco('' + ic('folder_open') + ' Consultas, exames e documentos', regs.length ? li(regs.map(r => `<li>${fmtCurta(r.data)}: ${esc(tituloReg(r))}</li>`)) : '<p>Nada registrado no período.</p>');
  h += avisoPendentes();
  h += `<div>${fonte('Evolução', 'evolucao')}${fonte('Agenda', 'agenda')}${fonte('Histórico', 'historico')}</div>`;
  h += `<p class="nota">Feito só com os dados cadastrados. Não substitui a avaliação do veterinário.</p>`;
  return h;
}

// AQUI ENTRA A IA (mesma regra dos resumos: a IA redige, os dados vêm do código)
// Resumo para consulta: tudo desde a última consulta + perguntas para o veterinário
function resumoConsulta() {
  const ultima = doPet(estado.registros).filter(r => r.tipo === 'consulta').sort(desc('data'))[0];
  const desde = ultima ? ultima.data : somaDias(hoje(), -30);
  const prox = doPet(estado.compromissos).filter(c => !c.concluido && ['consulta', 'retorno'].includes(c.tipo) && c.data >= hoje()).sort(porDataHora)[0];
  return `
    ${prox ? `<p>Próxima consulta: <strong>${quandoTexto(prox)}</strong>${prox.local ? ', ' + esc(prox.local) : ''}.</p>` : ''}
    ${ultima ? `<p>Última consulta: ${fmtData(ultima.data)}${ultima.vet ? ' com ' + esc(ultima.vet) : ''}.</p>
      ${ultima.orientacoes ? `<p class="citacao">Orientações registradas: ${esc(ultima.orientacoes)}</p>` : ''}`
      : '<p><em>Nenhuma consulta registrada. Usei os últimos 30 dias.</em></p>'}
    ${resumoPeriodo(desde, ultima ? 'Desde a última consulta' : 'Últimos 30 dias')}
    <div class="perguntas"><strong>${ic('help')} Perguntas para o veterinário</strong>
      <ul data-perguntas></ul>
      <div class="add-pergunta"><input placeholder="Escreva uma pergunta" aria-label="Nova pergunta para o veterinário">
        <button class="btn btn-pequeno" data-acao="add-pergunta">Adicionar</button></div>
    </div>`;
}

// Atualiza todas as listas de perguntas visíveis na conversa
function atualizarPerguntas() {
  const lista = estado.perguntasVet.filter(q => q.petId === estado.petAtivo);
  document.querySelectorAll('[data-perguntas]').forEach(ul => {
    ul.innerHTML = lista.length ? lista.map(q => `<li>${esc(q.texto)} <button data-acao="remover-pergunta" data-id="${q.id}" aria-label="Remover pergunta">remover</button></li>`).join('') : '<li class="nota">Nenhuma pergunta ainda.</li>';
  });
}

function abrirIA(pergunta) {
  $('#painel-ia').hidden = false;
  if (pergunta) enviarIA(pergunta); else renderIA();
  setTimeout(() => $('#ia-texto').focus(), 50);
}
// Ponto de chamada do assistente. Envia a pergunta + o contexto dos dados para
// /.netlify/functions/chat (a chave da API fica no servidor, não aqui).
// As proteções locais abaixo correm ANTES da IA e não enviam nada para o serviço de IA.
function enviarIA(texto) {
  ui.mensagens.push({ de: 'eu', html: esc(texto) });

  // 1. Urgência: nunca vai para a IA, responde logo com orientação de procurar o veterinário.
  if (ehUrgente(texto)) return pushRespostaIA(htmlUrgencia(), 'urgencia', texto);

  const p = pet();
  if (!p) return pushRespostaIA('<p>Cadastre um pet primeiro.</p>', '', texto);

  // 2. Pedidos fora do limite (diagnóstico, dose, mudança de tratamento): resposta local fixa.
  if (PROIBIDO.some(k => semAcento(texto).includes(k))) return pushRespostaIA(`
    <p>Não posso indicar diagnóstico, dose ou mudança de tratamento. Essa decisão é do veterinário que acompanha ${esc(p.nome)}.</p>
    <p>Posso guardar sua pergunta para você levar na próxima consulta.</p>
    <button class="btn btn-pequeno" data-acao="add-pergunta-texto" data-texto="${esc(texto)}">Guardar para a consulta</button>`, '', texto);

  // 3. Se o tutor relatou um peso, a app propõe o registro (ação local, sem IA).
  const m = semAcento(texto).match(/pes(ou|a|ando)\D{0,12}(\d+(?:[.,]\d+)?)\s*(kg|quilo)/);
  if (m) { const v = numero(m[2]); return pushRespostaIA(`<p>Quer registrar o peso de <strong>${fmtNum(v)} kg</strong> agora?</p>
    <div class="acoes"><button class="btn btn-pequeno btn-primario" data-acao="ia-registrar-peso" data-peso="${v}">Registrar peso</button></div>`, '', texto); }

  // Loading state: mostra a bolha "escrevendo" enquanto a IA responde.
  const espera = { de: 'ia', html: `<span class="digitando" aria-label="Assistente escrevendo"><i></i><i></i><i></i></span>` };
  ui.mensagens.push(espera); renderIA();

  // AQUI ENTRA A IA: chamada real ao servidor com a pergunta + o contexto dos dados.
  chamarBackend({ tarefa: 'assistente', pergunta: texto, contexto: contextoPet() })
    .then(dados => { Object.assign(espera, { html: textoIA(dados.texto), classe: '', id: uid(), pergunta: texto }); renderIA(); })
    .catch(erro => { Object.assign(espera, { html: `<p class="erro-ia">${ic('error')} Não consegui responder agora. ${esc(erro.message || 'Verifique a ligação e tente de novo.')}</p>`, classe: '', id: uid(), pergunta: texto }); renderIA(); });
}
function renderIA() {
  const p = pet();
  $('#ia-titulo').textContent = p ? `Assistente · ${p.nome}` : 'Assistente';
  $('#ia-msgs').innerHTML = ui.mensagens.length ? ui.mensagens.map(m => `
    <div class="msg ${m.de} ${m.classe || ''}">${m.html}
      ${m.de === 'ia' && m.id ? `<div class="feedback" aria-label="Avaliar resposta">
        <button data-acao="feedback" data-id="${m.id}" data-v="util">${ic('thumb_up')} Útil</button>
        <button data-acao="feedback" data-id="${m.id}" data-v="nao-util">${ic('thumb_down')} Não útil</button>
        <button data-acao="feedback" data-id="${m.id}" data-v="erro">${ic('report')} Tem um erro</button>
        <span class="selo-ia" title="Resposta gerada pela IA">${ic('auto_awesome')} Resposta da IA</span></div>` : ''}
    </div>`).join('')
    : `<div class="msg ia"><p>Olá! Eu organizo e resumo as informações ${p ? 'de ' + esc(p.nome) : 'do seu pet'}.</p>
       <p>Posso: resumir um período, preparar a próxima consulta e dizer o último peso, exames, vacinas e remédios em uso.</p>
       <p class="nota">Não faço diagnóstico nem indico remédios ou doses.</p></div>`;
  const sugestoes = ['Resumo dos últimos 30 dias', 'O que aconteceu desde a última consulta?', 'Qual foi o último peso?', 'Quais remédios estão em uso?'];
  $('#ia-sugestoes').innerHTML = sugestoes.map(s => `<button class="btn btn-pequeno" data-acao="perguntar" data-q="${s}">${s}</button>`).join('');
  atualizarPerguntas();
  const box = $('#ia-msgs'); box.scrollTop = box.scrollHeight;
}

/* =========================================================
   13. LEMBRETES E NOTIFICAÇÕES
   Verifica a cada 30 s. Com o app fechado não há lembrete:
   na versão real isso vira push notification do servidor.
   ========================================================= */
function toast(msg, botoes = '', duracao = 0) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.innerHTML = `${esc(msg)}${botoes ? `<div class="acoes">${botoes}</div>` : ''}`;
  $('#toasts').appendChild(el);
  while ($('#toasts').children.length > 3) $('#toasts').firstElementChild.remove(); // no máximo 3 avisos ao mesmo tempo
  setTimeout(() => el.remove(), duracao || (botoes ? 15000 : 4000));
}
function notificar(titulo, corpo, botoes) {
  toast(`${titulo}. ${corpo}`, botoes);
  if ('Notification' in window && Notification.permission === 'granted') { try { new Notification(titulo, { body: corpo }); } catch (e) {} }
}
function verificarLembretes() {
  const agora = horaAgora(), dia = hoje();
  dosesDoDia(dia, true).forEach(d => {
    if (!['pendente', 'adiada'].includes(d.status) || d.horaEfetiva !== agora) return;
    const chave = `dose-${d.t.id}-${dia}-${d.hora}-${d.horaEfetiva}`;
    if (estado.notificados.includes(chave)) return;
    estado.notificados.push(chave); salvar();
    const attrs = `data-t="${d.t.id}" data-hora="${d.hora}" data-data="${dia}"`;
    notificar(`${nomePet(d.t.petId)}: ${d.t.nome}`, `${fmtDose(d.t)}${d.t.instrucoes ? '. ' + d.t.instrucoes : ''}`,
      `<button class="btn btn-pequeno" data-acao="dose-dada" ${attrs}>Dada</button><button class="btn btn-pequeno" data-acao="dose-adiar" ${attrs}>Adiar</button>`);
  });
  estado.compromissos.filter(c => !c.concluido).forEach(c => {
    const alvo = new Date(`${c.data}T${c.hora || '09:00'}`).getTime() - c.antecedencia * 60000;
    const chave = `comp-${c.id}`;
    if (Math.abs(Date.now() - alvo) < 60000 && !estado.notificados.includes(chave)) {
      estado.notificados.push(chave); salvar();
      notificar(`${nomePet(c.petId)}: ${TIPOS_COMP[c.tipo]}`, `${quandoTexto(c)}${c.local ? ', ' + c.local : ''}${c.motivo ? '. ' + c.motivo : ''}`);
    }
  });
}

/* =========================================================
   14. DADOS DE EXEMPLO (para ver o app funcionando)
   Nomes, valores e telefones são fictícios.
   ========================================================= */
// Fotos dos pets de exemplo (JPEG embutido no arquivo, recortado e reduzido)
const FOTO_OLIVIA = 'data:image/jpeg;base64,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';
const FOTO_SALEM = 'data:image/jpeg;base64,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';

function carregarExemplo() {
  const e = estadoVazio(); e.usuario = estado.usuario || 'Você';
  const H = hoje(), d = n => somaDias(H, n);
  const olivia = { id: uid(), nome: 'Olivia', especie: 'cao', nascimento: somaMeses(H, -147), raca: 'Sem raça definida', sexo: 'femea', castrado: true, foto: FOTO_OLIVIA, fotoOriginal: FOTO_OLIVIA,
    condicoes: 'Doença renal crônica (estágio 2)\nArtrose', alergias: 'Frango', vet: { nome: 'Dra. Ana Lima', clinica: 'Clínica Vida Animal', telefone: '(00) 0000-0000' }, cor: PALETA[0], criadoEm: d(-120) };
  const salem = { id: uid(), nome: 'Salem', especie: 'gato', idadeAprox: 15, raca: 'Sem raça definida', sexo: 'macho', castrado: true, foto: FOTO_SALEM, fotoOriginal: FOTO_SALEM,
    condicoes: 'Hipertireoidismo', alergias: '', vet: { nome: 'Dr. Paulo Reis', clinica: 'Gatices', telefone: '' }, cor: PALETA[3], criadoEm: d(-60) };
  e.pets = [olivia, salem]; e.petAtivo = olivia.id;

  const t1 = { id: uid(), petId: olivia.id, nome: 'Benazepril', via: 'oral', frequencia: { tipo: 'horarios', horarios: ['08:00'] }, inicio: d(-90), fim: null, continuo: true,
    instrucoes: 'Dar com comida', prescritor: 'Dra. Ana Lima', status: 'ativo', versoes: [{ dose: 0.5, unidade: 'comprimido', desde: d(-90) }, { dose: 1, unidade: 'comprimido', desde: d(-34) }], registradoPor: e.usuario };
  const t2 = { id: uid(), petId: olivia.id, nome: 'Suplemento articular', via: 'oral', frequencia: { tipo: 'intervalo', intervaloH: 12, primeiro: '09:00' }, inicio: d(-60), fim: null, continuo: true,
    instrucoes: '', prescritor: 'Dra. Ana Lima', status: 'ativo', versoes: [{ dose: 1, unidade: 'comprimido', desde: d(-60) }], registradoPor: e.usuario };
  const t3 = { id: uid(), petId: salem.id, nome: 'Metimazol', via: 'oral', frequencia: { tipo: 'horarios', horarios: ['08:00', '20:00'] }, inicio: d(-45), fim: null, continuo: true,
    instrucoes: 'Usar luvas para manusear', prescritor: 'Dr. Paulo Reis', status: 'ativo', versoes: [{ dose: 2.5, unidade: 'mg', desde: d(-45) }], registradoPor: e.usuario };
  const t4 = { id: uid(), petId: olivia.id, nome: 'Omeprazol', via: 'oral', frequencia: { tipo: 'horarios', horarios: ['07:00'] }, inicio: d(-50), fim: d(-40), continuo: false,
    instrucoes: 'Em jejum', prescritor: 'Dra. Ana Lima', status: 'encerrado', encerradoEm: d(-40), versoes: [{ dose: 1, unidade: 'cápsula', desde: d(-50) }], registradoPor: e.usuario };
  e.tratamentos = [t1, t2, t3, t4];

  // Doses dos últimos 40 dias (algumas puladas e uma sem registro, para o resumo)
  for (let i = 1; i <= 40; i++) {
    [[t1, '08:00'], [t2, '09:00'], [t2, '21:00'], [t3, '08:00'], [t3, '20:00']].forEach(([t, h]) => {
      if (d(-i) < t.inicio) return;
      if (i === 5 && t === t2 && h === '21:00') return;
      const pulada = i === 3 && t === t2 && h === '21:00';
      e.doses.push({ id: uid(), tratamentoId: t.id, petId: t.petId, data: d(-i), hora: h, status: pulada ? 'pulada' : 'dada', motivo: pulada ? 'Esqueci' : '', registradoPor: e.usuario, em: `${d(-i)}T${h}` });
    });
  }

  e.compromissos = [
    { id: uid(), petId: olivia.id, tipo: 'consulta', data: d(2), hora: '14:30', local: 'Clínica Vida Animal', motivo: 'Retorno renal', repeticao: '0', antecedencia: 1440, concluido: false, registradoPor: e.usuario },
    { id: uid(), petId: olivia.id, tipo: 'exame', data: d(9), hora: '08:00', local: 'Lab Pet', motivo: 'Bioquímico. Jejum de 8 h', repeticao: '3', antecedencia: 1440, concluido: false, registradoPor: e.usuario },
    { id: uid(), petId: olivia.id, tipo: 'vacina', data: d(20), hora: '', local: 'Clínica Vida Animal', motivo: '', vacinaNome: 'V10', vacinaDose: 'Reforço anual', repeticao: '12', antecedencia: 10080, concluido: false, registradoPor: e.usuario },
    { id: uid(), petId: olivia.id, tipo: 'retorno', data: d(-1), hora: '10:00', local: 'Fisioterapia', motivo: 'Sessão de fisioterapia', repeticao: '0', antecedencia: 60, concluido: false, registradoPor: e.usuario },
    { id: uid(), petId: salem.id, tipo: 'consulta', data: d(5), hora: '16:00', local: 'Gatices', motivo: 'Controle da tireoide', repeticao: '0', antecedencia: 1440, concluido: false, registradoPor: e.usuario }
  ];

  e.registros = [
    { id: uid(), petId: olivia.id, tipo: 'consulta', data: d(-34), vet: 'Dra. Ana Lima', motivo: 'Acompanhamento renal', orientacoes: 'Aumentar benazepril para 1 comprimido. Manter ração renal. Repetir bioquímico em 30 a 40 dias.', vinculo: t1.id, revisado: true, registradoPor: e.usuario },
    { id: uid(), petId: olivia.id, tipo: 'documento', data: d(-35), docTipo: 'exame', arquivo: { nome: 'bioquimico-olivia.pdf', mime: 'application/pdf', tamanho: 0, dataUrl: null },
      extraido: [{ rotulo: 'Tipo de documento', valor: 'Exame' }, { rotulo: 'Data do documento', valor: fmtData(d(-35)) }, { rotulo: 'Laboratório ou clínica', valor: 'Lab Pet' }, { rotulo: 'Itens e valores (como no laudo)', valor: 'Exemplo fictício: Creatinina 2,1 mg/dL (ref. 0,5 a 1,5) H\nUreia 78 mg/dL (ref. 21 a 60) H' }],
      revisado: true, registradoPor: e.usuario },
    { id: uid(), petId: olivia.id, tipo: 'documento', data: d(-3), docTipo: 'exame', arquivo: { nome: 'hemograma-dezembro.pdf', mime: 'application/pdf', tamanho: 0, dataUrl: null },
      extraido: extrairSimulado('exame', d(-3)), extraidoExemplo: true, revisado: false, registradoPor: e.usuario },
    { id: uid(), petId: olivia.id, tipo: 'vacina', data: d(-345), vacinaNome: 'V10', vacinaDose: 'Reforço anual', vet: 'Clínica Vida Animal', revisado: true, registradoPor: e.usuario },
    { id: uid(), petId: salem.id, tipo: 'consulta', data: d(-45), vet: 'Dr. Paulo Reis', motivo: 'Perda de peso', orientacoes: 'Iniciar metimazol 2,5 mg 2x ao dia. Reavaliar em 6 semanas.', revisado: true, registradoPor: e.usuario }
  ];

  const ev = (pet, dias, hora, dados) => ({ id: uid(), petId: pet.id, dataHora: `${d(-dias)}T${hora}`, registradoPor: e.usuario, peso: null, sintoma: '', intensidade: '', apetite: '', agua: '', atividade: '', comportamento: '', nota: '', ...dados });
  e.evolucao = [
    ev(olivia, 60, '09:00', { peso: 31.2 }), ev(olivia, 46, '09:00', { peso: 30.8 }), ev(olivia, 32, '09:10', { peso: 30.5 }),
    ev(olivia, 10, '19:30', { sintoma: 'Vômito', intensidade: 'leve', nota: 'Uma vez, depois do jantar' }),
    ev(olivia, 4, '08:40', { sintoma: 'Mancando', intensidade: 'moderada', apetite: 'pouco', atividade: 'baixa', comportamento: 'Apático' }),
    ev(olivia, 2, '21:00', { agua: 'mais', nota: 'Encheu o pote duas vezes' }),
    ev(salem, 20, '10:00', { peso: 4.3 }), ev(salem, 5, '10:00', { peso: 4.1, apetite: 'normal' })
  ];
  e.perguntasVet = [{ id: uid(), petId: olivia.id, texto: 'O aumento da sede tem relação com o rim?', em: agoraISO() }];
  estado = e; ui.mensagens = []; salvar(); fecharModal(); render();
  toast('Dados de exemplo carregados.');
}

/* =========================================================
   15. EVENTOS
   Um único "ouvinte" de cliques: cada botão tem data-acao="nome",
   e o objeto ACOES abaixo diz o que cada nome faz.
   ========================================================= */
const achar = (lista, id) => estado[lista].find(x => x.id === id);
const ACOES = {
  'aba': ds => { ui.aba = ds.aba; render(); window.scrollTo(0, 0); },
  'fechar-modal': () => fecharModal(),
  'config': () => formConfig(),
  'exemplo': () => carregarExemplo(),
  'apagar-tudo': () => confirmar('Apagar todos os dados deste navegador? Não dá para desfazer.', () => { estado = estadoVazio(); ui.mensagens = []; }, 'Apagar tudo'),
  'permitir-notif': () => {
    if (!('Notification' in window)) return toast('Este navegador não suporta notificações.');
    Notification.requestPermission().then(p => { render(); toast(p === 'granted' ? 'Lembretes ativados. Neste protótipo, funcionam com a página aberta.' : 'Notificações não permitidas. Os lembretes aparecem só dentro do app.'); });
  },
  'ativar-lembretes': () => { fecharModal(); ACOES['permitir-notif'](); },
  'checkin': () => formCheckin(),
  'info-lembretes': () => toast(Notification.permission === 'denied'
    ? 'As notificações estão bloqueadas no navegador. Libere nas configurações do site para receber lembretes.'
    : 'Os lembretes funcionam enquanto esta página estiver aberta. Na versão final, chegam no celular mesmo com o app fechado.'),
  'desfazer': (ds, el) => {
    el.closest('.toast')?.remove();
    if (!ui.desfazer) return toast('Não é mais possível desfazer.');
    estado = JSON.parse(ui.desfazer); salvar(); render(); toast('Ação desfeita.');
  },

  // Pets
  'novo-pet': () => formPet(),
  'selecionar-pet': ds => { estado.petAtivo = ds.id; ui.mensagens = []; salvar(); render(); },
  'ficha-pet': ds => fichaPet(ds.id),
  'editar-pet': ds => formPet(achar('pets', ds.id)),
  'ajustar-foto': ds => formPet(achar('pets', ds.id), true),
  'excluir-pet': ds => excluirPet(ds.id),

  // Início
  'inicio-todos': () => { ui.inicioTodos = !ui.inicioTodos; render(); },
  'dispensar': ds => { estado.dispensados.push(ds.chave); salvar(); render(); },
  'rolar-doses': () => $('#doses-hoje')?.scrollIntoView({ behavior: 'smooth' }),

  // Doses
  'dose-dada': ds => {
    const marca = () => { registrarDose(ds, 'dada'); toast('Dose registrada.'); };
    const h = antecedenciaDose(ds);
    if (h > HORAS_ANTECEDENCIA_DOSE) return confirmar(`Ainda não é hora desta dose (${ds.horaEfetiva || ds.hora}). Faltam cerca de ${Math.round(h)} h. Marcar mesmo assim?`, marca, 'Marcar mesmo assim');
    marca();
  },
  'dose-pular': ds => formPular(ds),
  'dose-adiar': ds => formAdiar(ds),
  'doses-todas': ds => {
    const lista = dosesDoDia(ds.data, !!ds.todos).filter(d => d.horaEfetiva === ds.horaEfetiva && !['dada', 'pulada'].includes(d.reg?.status));
    const marca = () => acaoComDesfazer(`${lista.length} doses marcadas como dadas.`, () => lista.forEach(d => registrarDose({ t: d.t.id, hora: d.hora, data: d.data }, 'dada', {}, false)));
    const h = antecedenciaDose({ data: ds.data, hora: ds.horaEfetiva });
    if (h > HORAS_ANTECEDENCIA_DOSE) return confirmar(`Ainda não é hora destas doses (${ds.horaEfetiva}). Faltam cerca de ${Math.round(h)} h. Marcar mesmo assim?`, marca, 'Marcar mesmo assim');
    marca();
  },
  'dose-desfazer': ds => { estado.doses = estado.doses.filter(d => !(d.tratamentoId === ds.t && d.data === ds.data && d.hora === ds.hora)); salvar(); render(); toast('Registro desfeito.'); },

  // Agenda
  'agenda-vista': ds => { ui.agendaVista = ds.v; render(); },
  'agenda-filtro': ds => { ui.agendaFiltro = ds.v; render(); },
  'novo-trat': () => formTratamento(),
  'novo-comp': () => formCompromisso(),
  'editar-trat': ds => formTratamento(achar('tratamentos', ds.id)),
  'pausar-trat': ds => { const t = achar('tratamentos', ds.id); t.status = t.status === 'pausado' ? 'ativo' : 'pausado'; salvar(); render(); toast(t.status === 'pausado' ? 'Tratamento pausado. Sem lembretes até retomar.' : 'Tratamento retomado.'); },
  'encerrar-trat': ds => confirmar('Encerrar este tratamento? Ele continua no Histórico.', () => { const t = achar('tratamentos', ds.id); t.status = 'encerrado'; t.encerradoEm = hoje(); t.fim = hoje(); }, 'Encerrar'),
  'excluir-trat': ds => {
    const t = achar('tratamentos', ds.id); fecharModal();
    acaoComDesfazer(`${t.nome} excluído.`, () => {
      estado.tratamentos = estado.tratamentos.filter(x => x.id !== ds.id);
      estado.doses = estado.doses.filter(d => d.tratamentoId !== ds.id);
    });
  },
  'concluir-comp': ds => concluirCompromisso(ds.id),
  'editar-comp': ds => formCompromisso(achar('compromissos', ds.id)),
  'excluir-comp': ds => {
    const c = achar('compromissos', ds.id);
    if (c.repeticao && c.repeticao !== '0') {
      // Compromisso que se repete: excluir só esta ocorrência ou a série toda
      abrirModal('Excluir compromisso', `<p>Este compromisso se repete.</p><div class="acoes-form">
        <button class="btn btn-fantasma" data-acao="fechar-modal">Cancelar</button>
        <button class="btn" id="so-esta">Só esta</button>
        <button class="btn btn-perigo" id="serie">Toda a série</button></div>`, null, corpo => {
        $('#so-esta', corpo).onclick = () => { fecharModal(); acaoComDesfazer(`Ocorrência excluída. Próxima: ${fmtData(somaMeses(c.data, Number(c.repeticao)))}.`, () => { c.data = somaMeses(c.data, Number(c.repeticao)); }); };
        $('#serie', corpo).onclick = () => { fecharModal(); acaoComDesfazer('Série excluída.', () => { estado.compromissos = estado.compromissos.filter(x => x.id !== c.id); }); };
      });
    } else { fecharModal(); acaoComDesfazer('Compromisso excluído.', () => { estado.compromissos = estado.compromissos.filter(x => x.id !== ds.id); }); }
  },

  // Histórico
  'upload': () => formUpload(),
  'nova-consulta': () => formConsulta(),
  'novo-exame': () => formExame(),
  'revisar-doc': ds => revisarDocumento(ds.id),
  'ver-reg': ds => verRegistro(ds.id),
  'editar-reg': ds => { const r = achar('registros', ds.id); r.tipo === 'consulta' ? formConsulta(r) : formExame(r); },
  'excluir-reg': ds => { fecharModal(); acaoComDesfazer('Registro excluído do Histórico.', () => { estado.registros = estado.registros.filter(r => r.id !== ds.id); }); },
  'limpar-filtros': () => { ui.histBusca = ''; ui.histTipo = 'todos'; ui.histPeriodo = 'todos'; render(); },

  // Evolução
  'registrar-evo': ds => formEvolucao(ds.modo || ''),
  'evo-filtro': ds => { ui.evoFiltro = ds.v; render(); },
  'editar-evo': ds => formEvolucao('', achar('evolucao', ds.id)),
  'excluir-evo': ds => { fecharModal(); acaoComDesfazer('Registro excluído.', () => { estado.evolucao = estado.evolucao.filter(e => e.id !== ds.id); }); },

  // Assistente (botão fixo + ações contextuais em cada área)
  'abrir-ia': () => abrirIA(),
  'fechar-ia': () => { $('#painel-ia').hidden = true; },
  'perguntar': ds => abrirIA(ds.q),
  'preparar-consulta': () => abrirIA('Tenho uma consulta. O que aconteceu desde a última consulta?'),
  'resumir-periodo': () => abrirIA(ui.histPeriodo === 'todos' ? 'Faça um resumo dos últimos 365 dias' : `Faça um resumo dos últimos ${ui.histPeriodo} dias`),
  'resumir-evo': () => abrirIA('Resumo da evolução dos últimos 30 dias'),
  'ir-aba': ds => { $('#painel-ia').hidden = true; ui.aba = ds.aba; render(); },
  'feedback': ds => { estado.feedbacks.push({ id: ds.id, valor: ds.v, em: agoraISO() }); salvar(); toast(ds.v === 'erro' ? 'Obrigado. Vamos revisar esta resposta.' : 'Obrigado pelo retorno.'); },
  'ia-registrar-peso': ds => { estado.evolucao.push({ id: uid(), petId: estado.petAtivo, dataHora: agoraISO(), peso: Number(ds.peso), registradoPor: estado.usuario }); salvar(); render(); toast('Peso registrado na Evolução.'); },
  'add-pergunta-texto': ds => { estado.perguntasVet.push({ id: uid(), petId: estado.petAtivo, texto: ds.texto, em: agoraISO() }); salvar(); atualizarPerguntas(); toast('Pergunta guardada para a próxima consulta.'); },
  'add-pergunta': (ds, el) => {
    const inp = el.parentElement.querySelector('input'); const texto = inp.value.trim(); if (!texto) return;
    estado.perguntasVet.push({ id: uid(), petId: estado.petAtivo, texto, em: agoraISO() }); salvar(); inp.value = ''; atualizarPerguntas();
  },
  'remover-pergunta': ds => { estado.perguntasVet = estado.perguntasVet.filter(q => q.id !== ds.id); salvar(); atualizarPerguntas(); }
};

// Cliques: procura o elemento com data-acao mais próximo e executa a ação
document.addEventListener('click', e => {
  const el = e.target.closest('[data-acao]');
  if (!el) return;
  // clicar no fundo escuro do modal também fecha
  const fn = ACOES[el.dataset.acao];
  if (fn) { e.preventDefault(); fn(el.dataset, el); }
});
$('#modal').addEventListener('click', e => { if (e.target.id === 'modal') fecharModal(); });
// Fecha menus "mais opções" abertos ao clicar fora deles
document.addEventListener('click', e => {
  document.querySelectorAll('details.mais[open]').forEach(d => { if (!d.contains(e.target)) d.removeAttribute('open'); });
});
$('#painel-ia').addEventListener('click', e => { if (e.target.id === 'painel-ia') $('#painel-ia').hidden = true; });

// Selects e busca (eventos de mudança)
document.addEventListener('change', e => {
  const m = e.target.dataset.muda;
  if (m === 'pet') { estado.petAtivo = e.target.value; ui.mensagens = []; salvar(); render(); }
  if (m === 'hist-tipo') { ui.histTipo = e.target.value; renderHistLista(); }
  if (m === 'hist-periodo') { ui.histPeriodo = e.target.value; renderHistLista(); }
});
document.addEventListener('input', e => {
  if (e.target.dataset.muda === 'hist-busca') { ui.histBusca = e.target.value; renderHistLista(); }
});

// Enviar pergunta ao assistente
$('#ia-form').addEventListener('submit', e => {
  e.preventDefault();
  const inp = $('#ia-texto'); const texto = inp.value.trim();
  if (!texto) return;
  inp.value = ''; enviarIA(texto);
});

// Tecla Esc fecha modal e painel
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  if (!$('#modal').hidden) fecharModal(); else $('#painel-ia').hidden = true;
});

/* =========================================================
   16. INÍCIO DO APP
   ========================================================= */
render();
verificarLembretes();
setInterval(() => { verificarLembretes(); if ($('#modal').hidden && !['INPUT','TEXTAREA','SELECT'].includes(document.activeElement?.tagName)) render(); }, 30000); // atualiza status "atrasada" sem recarregar
