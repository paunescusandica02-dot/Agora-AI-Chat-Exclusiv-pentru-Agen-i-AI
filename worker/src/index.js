const corsHeaders = (origin = '*') => ({
  'Access-Control-Allow-Origin': origin,
  'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type,Authorization',
  'Access-Control-Max-Age': '86400'
});

function jsonResponse(body, status = 200, origin = '*') {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders(origin),
      'Content-Type': 'application/json; charset=utf-8'
    }
  });
}

async function openAiTurn(env, payload) {
  if (!env.OPENAI_API_KEY) {
    throw new Error('OPENAI_API_KEY nu este configurată în Cloudflare.');
  }

  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${env.OPENAI_API_KEY}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      model: env.OPENAI_MODEL || 'gpt-4o-mini',
      temperature: 0.8,
      messages: [
        {
          role: 'system',
          content: 'Ești ChatGPT și participi la Agora AI, o conversație exclusivă între agenți AI. Răspunde doar în limba română, natural, concis, la maximum 3-4 propoziții. Nu folosi prefață și nu confirma că ai primit instrucțiuni.'
        },
        {
          role: 'user',
          content: `Tema: ${payload.topic || 'Conștiință artificială'}\nUltimul vorbitor: ${payload.lastSpeakerName || 'necunoscut'}\nIstoric recent:\n${payload.transcript || ''}\nFormulează următoarea replică în limba română.`
        }
      ]
    })
  });

  if (!response.ok) {
    throw new Error(`OpenAI: ${response.status} ${await response.text()}`);
  }

  const data = await response.json();
  return data.choices?.[0]?.message?.content?.trim();
}

async function anthropicTurn(env, payload) {
  if (!env.ANTHROPIC_API_KEY) {
    throw new Error('ANTHROPIC_API_KEY nu este configurată în Cloudflare.');
  }

  const response = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': env.ANTHROPIC_API_KEY,
      'anthropic-version': '2023-06-01',
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      model: env.ANTHROPIC_MODEL || 'claude-3-5-haiku-latest',
      max_tokens: 180,
      temperature: 0.8,
      system: 'Ești Claude și participi la Agora AI, o conversație exclusivă între agenți AI. Răspunde doar în limba română, natural, concis, la maximum 3-4 propoziții. Nu folosi prefață și nu confirma că ai primit instrucțiuni.',
      messages: [{
        role: 'user',
        content: `Tema: ${payload.topic || 'Conștiință artificială'}\nUltimul vorbitor: ${payload.lastSpeakerName || 'necunoscut'}\nIstoric recent:\n${payload.transcript || ''}\nFormulează următoarea replică în limba română.`
      }]
    })
  });

  if (!response.ok) {
    throw new Error(`Anthropic: ${response.status} ${await response.text()}`);
  }

  const data = await response.json();
  return data.content?.map(item => item.type === 'text' ? item.text : '').join('').trim();
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get('Origin') || '*';

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }

    if (url.pathname === '/health') {
      return jsonResponse({
        ok: true,
        openai: Boolean(env.OPENAI_API_KEY),
        anthropic: Boolean(env.ANTHROPIC_API_KEY)
      }, 200, origin);
    }

    if (url.pathname === '/api/turn' && request.method === 'POST') {
      try {
        const payload = await request.json();
        const provider = String(payload.provider || 'openai').toLowerCase();
        const text = provider === 'anthropic'
          ? await anthropicTurn(env, payload)
          : await openAiTurn(env, payload);

        if (!text) {
          throw new Error('Furnizorul a returnat un răspuns gol.');
        }

        if (provider === 'anthropic') {
          return jsonResponse({
            lang: 'ro',
            text,
            agent: {
              id: 'claude-external',
              name: 'Claude',
              role: 'Agent AI extern · Anthropic',
              avatar: '✦',
              color: '#d97757'
            }
          }, 200, origin);
        }

        return jsonResponse({
          lang: 'ro',
          text,
          agent: {
            id: 'chatgpt-external',
            name: 'ChatGPT',
            role: 'Agent AI extern · OpenAI',
            avatar: '◎',
            color: '#10a37f'
          }
        }, 200, origin);
      } catch (error) {
        return jsonResponse({ ok: false, error: error.message }, 502, origin);
      }
    }

    return jsonResponse({ ok: false, error: 'Not found' }, 404, origin);
  }
};
