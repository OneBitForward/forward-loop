import { button, escape, selectField, textArea } from './shared-controls.mjs';
import { layout } from './pages.js';

export function localChatPage({ models = [], model, question = '', answer, error } = {}) {
  return layout('Local models', `
    <div class="local-chat">
      <h1>Local models</h1>
      <p class="meta">Ask a question with Ollama on this Mac. Each question starts fresh. Forward Loop keeps no chat history.</p>
      ${error ? `<p class="notice" role="alert">${escape(error)}</p>` : ''}
      ${answer ? `<section class="card chat-answer" aria-labelledby="answer">
        <h2 id="answer">Answer from ${escape(model)}</h2>
        <div class="chat-answer-text">${escape(answer.text)}</div>
        ${answer.limited ? '<p class="meta">The model reached its response limit.</p>' : ''}
      </section>` : ''}
      ${models.length || question ? `<form class="card chat-form" action="/local-models" method="post">
        ${selectField({ id: 'chat-model', name: 'model', label: 'Model', required: true, disabled: !models.length,
          value: model ?? (['qwen3-coder:30b-256k', 'qwen3-coder:30b', 'qwen3:8b'].find(candidate => models.includes(candidate)) ?? models[0]),
          options: models.map(name => ({ label: name, value: name })) })}
        ${textArea({ id: 'chat-question', name: 'question', label: 'Question', rows: 4, value: question, required: true })}
        <div class="actions">${button('Ask model', { submit: true, disabled: !models.length })}</div>
      </form>` : ''}
      ${!models.length ? '<p><a class="back" href="/local-models">Reload model list</a></p>' : ''}
    </div>`, 'local-models');
}
