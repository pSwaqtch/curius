/** Render an interactive, tab-local todo list without persistence or backend calls. */

import { collapsibleTitle, element } from "./dom.mjs";

const MAX_TASK_LENGTH = 240;

/** @returns {HTMLElement} */
export function createTodos() {
  const panel = element("aside", { class: "workspace-panel workspace-todos", "aria-labelledby": "todo-title" });
  const heading = element("div", { class: "workspace-heading" });
  const title = collapsibleTitle(panel, "todo-title", "To do");
  const count = element("span", { class: "workspace-count", "aria-label": "Open tasks" }, "0");
  heading.append(title, count);
  const form = element("form", { class: "todo-form", "aria-label": "Add a task" });
  const input = element("input", {
    type: "text", placeholder: "Add a task…", "aria-label": "New task",
    maxlength: String(MAX_TASK_LENGTH), autocomplete: "off",
  });
  const add = element("button", { type: "submit", "aria-label": "Add task", title: "Add task" }, "+");
  form.append(input, add);
  const list = element("ul", { class: "todo-list", "aria-label": "Tasks" });
  const empty = element("p", { class: "workspace-message todo-empty" }, "A little space for what’s next.");
  const status = element("p", { class: "todo-status", role: "status", "aria-live": "polite" });
  const hint = element("p", { class: "workspace-footnote" }, "Tasks stay in this tab.");
  panel.append(heading, form, list, empty, status, hint);

  /** @type {Array<{id: string, text: string, completed: boolean}>} */
  let tasks = [];
  function render() {
    const active = tasks.filter((task) => !task.completed).length;
    count.textContent = String(active);
    empty.hidden = tasks.length > 0;
    list.replaceChildren(...tasks.map((task) => {
      const row = element("li", { class: `todo-item${task.completed ? " is-complete" : ""}` });
      const label = element("label", { class: "todo-label" });
      const check = element("input", { type: "checkbox", "aria-label": `Complete ${task.text}` });
      check.checked = task.completed;
      check.addEventListener("change", () => {
        task.completed = check.checked;
        row.classList.toggle("is-complete", task.completed);
        count.textContent = String(tasks.filter((item) => !item.completed).length);
        status.textContent = task.completed ? "Task completed." : "Task reopened.";
      });
      label.append(check, element("span", {}, task.text));
      const remove = element("button", { type: "button", class: "todo-remove", "aria-label": `Delete ${task.text}` }, "×");
      remove.addEventListener("click", () => {
        tasks = tasks.filter((item) => item.id !== task.id);
        render();
        input.focus();
        status.textContent = "Task removed.";
      });
      row.append(label, remove);
      return row;
    }));
  }
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const text = input.value.trim();
    if (!text) {
      status.textContent = "Enter a task first.";
      input.focus();
      return;
    }
    tasks.push({ id: crypto.randomUUID(), text, completed: false });
    input.value = "";
    render();
    input.focus();
    status.textContent = "Task added.";
  });
  return panel;
}
