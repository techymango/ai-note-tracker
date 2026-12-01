import type { ChatMessage, Settings } from '../../types';
import { JSON_FIX_PROMPT, ANALYSIS_PROMPTS } from './prompts';
import type { AIMode } from '../../types';

const PERPLEXITY_API_URL = 'https://api.perplexity.ai/chat/completions';

export interface PerplexityMessage {
    role: 'system' | 'user' | 'assistant';
    content: string;
}

interface PerplexityOptions {
    model?: string;
    temperature?: number;
    max_tokens?: number;
    response_format?: object;
    disable_search?: boolean;
}

/** Read a message from an unknown thrown value. */
export function errorMessage(error: unknown, fallback = 'Request failed'): string {
    return error instanceof Error ? error.message : fallback;
}

/**
 * Build a request from stored chat history. The API requires strict
 * user/assistant alternation after the system prompt, so stored error
 * messages (role 'system') are dropped, a dangling user turn from a failed
 * request is replaced by the newer one, and the history never ends on a user
 * turn before the new user message is appended.
 */
export function buildChatMessages(
    systemPrompt: string,
    history: ChatMessage[],
    userMsg: string
): PerplexityMessage[] {
    const turns: PerplexityMessage[] = [];
    for (const msg of history) {
        if (msg.role === 'system') continue;
        const last = turns[turns.length - 1];
        if (msg.role === 'user') {
            if (last?.role === 'user') turns.pop();
            turns.push({ role: 'user', content: msg.content });
        } else if (last?.role === 'user') {
            turns.push({ role: 'assistant', content: msg.content });
        }
    }
    if (turns[turns.length - 1]?.role === 'user') turns.pop();
    return [
        { role: 'system', content: systemPrompt },
        ...turns,
        { role: 'user', content: userMsg },
    ];
}

export async function callPerplexity(
    messages: PerplexityMessage[],
    settings: Settings,
    options: PerplexityOptions = {}
): Promise<string> {
    const apiKey = settings.apiKey || import.meta.env.VITE_PERPLEXITY_API_KEY;

    if (!apiKey) {
        throw new Error('Perplexity API Key is missing. Please add it in Settings.');
    }

    const payload = {
        model: settings.model || 'sonar-pro',
        messages,
        temperature: options.temperature ?? 0.2,
        top_p: 0.9,
        stream: false,
        ...(options.max_tokens ? { max_tokens: options.max_tokens } : {}),
        ...(options.response_format ? { response_format: options.response_format } : {}),
        // Grounded modes (analysis, connect, titles) turn web search off so the
        // model answers only from the user's notes.
        ...(options.disable_search !== undefined ? { disable_search: options.disable_search } : {}),
    };

    try {
        const response = await fetch(PERPLEXITY_API_URL, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${apiKey}`,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(payload),
        });

        if (!response.ok) {
            const errorText = await response.text();
            throw new Error(`API Error ${response.status}: ${errorText}`);
        }

        const data = await response.json();
        return data.choices[0]?.message?.content || '';
    } catch (error) {
        console.error('Perplexity Call Failed:', error);
        throw error;
    }
}

/** Models sometimes wrap JSON in ```json fences or add prose around it. */
export function extractJSON(raw: string): string {
    const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
    const text = (fenced ? fenced[1] : raw).trim();
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    return start !== -1 && end > start ? text.slice(start, end + 1) : text;
}

export async function callPerplexityJSON<T>(
    messages: PerplexityMessage[],
    settings: Settings
): Promise<T> {
    // response_format: { type: 'json_object' } is rejected by the API (400),
    // so JSON is enforced through the system prompt plus one repair retry.
    // Network/API errors propagate immediately; only parse failures are retried.
    const content = await callPerplexity(messages, settings, { disable_search: true });
    try {
        return JSON.parse(extractJSON(content)) as T;
    } catch {
        console.warn('JSON parse failed, retrying with repair prompt...');
        const repairMessages: PerplexityMessage[] = [
            ...messages,
            { role: 'assistant', content },
            { role: 'user', content: JSON_FIX_PROMPT },
        ];
        const repaired = await callPerplexity(repairMessages, settings, { disable_search: true });
        return JSON.parse(extractJSON(repaired)) as T;
    }
}

export async function generateTitle(content: string, settings: Settings): Promise<string> {
    if (!content || content.length < 10) return "Untitled";

    const messages: PerplexityMessage[] = [
        { role: 'system', content: 'You are a precise summarizer. Generate a title for the provided text. MAXIMUM 2 words. Return ONLY the title text. No quotes. No preamble.' },
        { role: 'user', content }
    ];

    try {
        const title = await callPerplexity(messages, settings, {
            temperature: 0.1, // Deterministic
            disable_search: true
        });
        const cleanTitle = title.replace(/['"]/g, '').trim();
        const words = cleanTitle.split(/\s+/).slice(0, 2).join(' ');
        return words.length > 20 ? words.slice(0, 20) : words;
    } catch (e) {
        console.error("Title generation failed", e);
        return "Untitled";
    }
}

export async function runAnalysis(
    notesContent: string,
    mode: AIMode,
    settings: Settings
): Promise<string> {
    const systemPrompt = ANALYSIS_PROMPTS[mode];

    const messages: PerplexityMessage[] = [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: notesContent }
    ];

    try {
        return await callPerplexity(messages, settings, {
            temperature: 0.3,
            disable_search: true
        });
    } catch (e) {
        console.error("Analysis failed", e);
        throw e;
    }
}
