import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { ReviewError } from '../evidence-store.js';
import { errorPage, inbox, proposalPage, proposalPath } from './pages.js';
import { designSystem } from './design-system.js';
import { LocalChatError, createLocalChat, questionLimit } from '../local-model/chat.js';
import { localChatPage } from './local-chat.js';

const route = /^\/projects\/([a-z0-9]+(?:-[a-z0-9]+)*)\/proposals\/([1-9][0-9]*)(\/decision)?$/;
const readStyle = name => readFileSync(new URL(name, import.meta.url), 'utf8');
const sharedStyles = readStyle('shared-base.css');
const guide = designSystem(sharedStyles);
const stylesheet = [sharedStyles, readStyle('review.css'), readStyle('design-system.css'), guide.styles].join('\n');
const securityHeaders = {
  'Cache-Control': 'no-store',
  'Content-Security-Policy': "default-src 'none'; style-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
};

function reply(response, code, body, type = 'text/html; charset=utf-8') {
  response.writeHead(code, { ...securityHeaders, 'Content-Type': type });
  response.end(body);
}

async function readForm(request, byteLimit = 32_768) {
  if (request.headers['content-type']?.split(';')[0].trim() !== 'application/x-www-form-urlencoded') {
    throw new ReviewError('Submit this request using the form.', 415);
  }
  const chunks = [];
  let length = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    length += chunk.length;
    if (length > byteLimit) {
      request.resume();
      throw new ReviewError('The request exceeds the form size limit.', 413);
    }
    chunks.push(chunk);
  }
  return new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
}

async function parseDecision(request) {
  const fields = await readForm(request);
  const lines = name => (fields.get(name) ?? '').split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const acceptanceTest = fields.get('acceptanceTest')?.trim() ?? '';
  const constraints = lines('constraints');
  const requirements = acceptanceTest || constraints.length ? { requirements: { acceptanceTest, constraints } } : {};
  return {
    revision: fields.get('revision'),
    outcome: fields.get('outcome'),
    reason: fields.get('reason'),
    draft: {
      title: fields.get('title'),
      scope: fields.get('scope'),
      cost: fields.get('cost'),
      unknowns: lines('unknowns'),
      alternatives: lines('alternatives'),
      ...requirements,
    },
  };
}

async function showLocalChat(chat, request, response, origin) {
  const page = {};
  try {
    if (request.method === 'POST') {
      if (request.headers.origin !== origin) throw new LocalChatError('Open the form from the local dashboard.', 403);
      // Percent-encoded non-ASCII text can use nine bytes per UTF-16 code unit.
      const fields = await readForm(request, 65_536);
      page.model = fields.get('model');
      const question = fields.get('question');
      page.question = question?.slice(0, questionLimit);
      page.answer = await chat.ask(page.model, question);
    }
    page.models = await chat.listModels();
    if (!page.models.length) page.error = 'No local models installed. Download a model in Ollama, then reload.';
    return reply(response, 200, localChatPage(page));
  } catch (error) {
    if (!(error instanceof LocalChatError || error instanceof ReviewError)) throw error;
    if (request.method === 'POST' && error.status !== 403) {
      try { page.models = await chat.listModels(); } catch { /* The runtime may have stopped. */ }
    }
    return reply(response, error.status, localChatPage({ ...page, error: error.message }));
  }
}

export function createReviewServer(store, { chat = createLocalChat(), remoteAccess } = {}) {
  return createServer(async (request, response) => {
    const localHost = `127.0.0.1:${request.socket.localPort}`;
    const remote = remoteAccess && request.headers.host === remoteAccess.host;
    const host = remote ? remoteAccess.host : localHost;
    const origin = `${remote ? 'https' : 'http'}://${host}`;
    let proposal;
    try {
      if (request.headers.host !== host) throw new ReviewError('Use the review URL.', 403);
      if (remote && (request.socket.remoteAddress !== '127.0.0.1'
        || request.headers['tailscale-user-login'] !== remoteAccess.directorLogin)) {
        throw new ReviewError('Director access required.', 403);
      }
      if (request.method === 'GET' && request.url === '/review.css') {
        return reply(response, 200, stylesheet, 'text/css; charset=utf-8');
      }
      if (request.method === 'GET' && request.url === '/') {
        return reply(response, 200, inbox(store.listProposals()));
      }
      if (request.url === '/local-models' && ['GET', 'POST'].includes(request.method)) {
        return await showLocalChat(chat, request, response, origin);
      }
      if (request.method === 'GET' && request.url === '/design-system') {
        return reply(response, 200, guide.page);
      }
      if (request.method === 'GET' && request.url === '/design-system/themes') {
        response.writeHead(302, { ...securityHeaders, Location: '/design-system#palettes' });
        return response.end();
      }
      const match = route.exec(request.url);
      if (!match) throw new ReviewError('Page not found.', 404);

      const [, project, id, action] = match;
      if (request.method === 'GET' && !action) {
        return reply(response, 200, proposalPage(store.showProposal(project, id)));
      }
      if (request.method !== 'POST' || !action) throw new ReviewError('Page not found.', 404);
      if (request.headers.origin !== origin) throw new ReviewError('Open the review form from the local dashboard.', 403);

      const decision = await parseDecision(request);
      proposal = store.showProposal(project, id);
      store.decideProposal(project, id, decision.revision, decision.outcome, decision.reason, decision.draft);
      response.writeHead(303, { ...securityHeaders, Location: proposalPath(project, id) });
      response.end();
    } catch (error) {
      if (error instanceof ReviewError) {
        const body = proposal && (error.status === 400 || error.status === 409)
          ? proposalPage(proposal, error.message)
          : errorPage('Review request', error.message);
        return reply(response, error.status, body);
      }
      console.error(error);
      return reply(response, 500, errorPage('Review unavailable', 'Try again from the inbox.'));
    }
  });
}
