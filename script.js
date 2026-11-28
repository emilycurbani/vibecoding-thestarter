// 1. Seleciona os elementos que serão utilizados.
const form = document.querySelector("#task-form");
const input = document.querySelector("#task-input");
const taskList = document.querySelector("#task-list");
const emptyState = document.querySelector("#empty-state");
const taskCount = document.querySelector("#task-count");
const aiInput = document.querySelector("#ai-input");
const aiButton = document.querySelector("#ai-button");
const aiStatus = document.querySelector("#ai-status");

// 2. Recupera as tarefas guardadas no navegador.
// Se não houver tarefas guardadas, começa com uma lista vazia.
let tasks = [];

try {
  tasks = JSON.parse(localStorage.getItem("minhas-tarefas")) || [];
} catch (error) {
  tasks = [];
}

// 3. Guarda a lista atual no armazenamento local do navegador.
function saveTasks() {
  localStorage.setItem("minhas-tarefas", JSON.stringify(tasks));
}

// 4. Atualiza a interface com base nas tarefas existentes.
function renderTasks() {
  taskList.innerHTML = "";

  // Se a lista estiver vazia, mostra a mensagem de estado vazio.
  const hasTasks = tasks.length > 0;
  emptyState.hidden = hasTasks;
  taskCount.textContent = `${tasks.length} ${tasks.length === 1 ? "tarefa" : "tarefas"}`;

  // Cria um item e um checkbox para cada tarefa.
  tasks.forEach((task) => {
    const item = document.createElement("li");
    item.className = "task-item";

    if (task.completed) {
      item.classList.add("completed");
    }

    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.className = "task-checkbox";
    checkbox.checked = task.completed;
    checkbox.setAttribute("aria-label", `Concluir tarefa: ${task.text}`);

    // Quando o checkbox muda, atualiza o estado da tarefa.
    checkbox.addEventListener("change", () => {
      task.completed = checkbox.checked;
      saveTasks();
      renderTasks();
    });

    const text = document.createElement("span");
    text.className = "task-text";
    text.textContent = task.text;

    item.append(checkbox, text);
    taskList.appendChild(item);
  });
}

// 5. Recebe o texto do formulário e cria uma nova tarefa.
form.addEventListener("submit", (event) => {
  event.preventDefault();

  const taskText = input.value.trim();

  // Impede a criação de tarefas vazias.
  if (!taskText) {
    input.focus();
    return;
  }

  tasks.push({
    id: Date.now(),
    text: taskText,
    completed: false
  });

  saveTasks();
  renderTasks();

  // Limpa o campo e deixa o cursor pronto para a próxima tarefa.
  form.reset();
  input.focus();
});

// 6. Liga/desliga o estado de carregamento do botão da IA.
function setAiLoading(isLoading) {
  aiButton.disabled = isLoading;
  aiButton.textContent = isLoading ? "A gerar…" : "Sugerir com IA";
}

// 7. Pede sugestões de tarefas à IA através da Netlify Function.
// A chamada vai para /.netlify/functions/chat, onde a chave fica só no servidor.
aiButton.addEventListener("click", async () => {
  const prompt = aiInput.value.trim();

  // Sem texto não há nada para pedir à IA.
  if (!prompt) {
    aiInput.focus();
    return;
  }

  setAiLoading(true);
  aiStatus.classList.remove("is-error");
  aiStatus.textContent = "A gerar sugestões…";

  try {
    const response = await fetch("/.netlify/functions/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt })
    });

    const data = await response.json().catch(() => ({}));

    // Erro devolvido pela função (ex.: chave em falta, limite atingido).
    if (!response.ok) {
      throw new Error(data.error || `A função devolveu o estado ${response.status}.`);
    }

    // A função devolve uma tarefa por linha.
    const suggestions = (data.text || "")
      .split("\n")
      .map((line) => line.replace(/^\s*[-*\d.)\s]+/, "").trim())
      .filter(Boolean);

    if (suggestions.length === 0) {
      throw new Error("A IA não devolveu nenhuma sugestão.");
    }

    suggestions.forEach((text) => {
      tasks.push({ id: Date.now() + Math.random(), text, completed: false });
    });

    saveTasks();
    renderTasks();

    aiStatus.textContent = `${suggestions.length} tarefa(s) adicionada(s) com sucesso.`;
    aiInput.value = "";
  } catch (error) {
    aiStatus.classList.add("is-error");
    aiStatus.textContent = `Erro: ${error.message}`;
  } finally {
    setAiLoading(false);
  }
});

// 8. Mostra a lista assim que a aplicação é iniciada.
renderTasks();
