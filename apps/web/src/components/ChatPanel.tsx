/**
 * Design assistant: chat or talk to edit the project in plain language
 * ("add a Shure SLXD24 on stage and plug it into channel 3", "what's wrong
 * with my livestream audio?", "make me a BOM for a second mic setup").
 */
import { useEffect, useRef, useState } from 'react';
import { Bot, Loader2, Mic, MicOff, Plus, Send, Square, Wrench, X } from 'lucide-react';
import { projectSnapshot, type ChatMessage, type ChatToolResult, type ChatTurnResult } from '@signalforge/core';
import { useStore } from '../store';
import { api } from '../api';
import { describeTool, runTool } from '../lib/chatTools';

const histories = new Map<string, { messages: ChatMessage[]; lastSnapshot?: string }>();

interface SpeechRec {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void;
  onend: () => void;
  onerror: (e: { error: string }) => void;
  start(): void;
  stop(): void;
}

const SUGGESTIONS = [
  'Add an Allen & Heath ZED-24 at the sound desk and two Shure SM58 vocal mics on stage, then connect the mics to channels 1 and 2.',
  'Check my system and tell me the three most important problems in plain language.',
  'Which accessories am I missing (cables, DI boxes, stands, power) for what is on the drawing?',
  'Make a list of everything needed to add a second wireless handheld mic.',
];

export function ChatPanel() {
  const project = useStore((s) => s.project);
  const { setChatOpen, toast } = useStore.getState();
  const key = project?.id ?? '';
  const [messages, setMessages] = useState<ChatMessage[]>(() => histories.get(key)?.messages ?? []);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [live, setLive] = useState('');
  const [progress, setProgress] = useState<string[]>([]);
  const [listening, setListening] = useState(false);
  const abort = useRef<AbortController>();
  const rec = useRef<SpeechRec>();
  const bottom = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMessages(histories.get(key)?.messages ?? []);
  }, [key]);
  useEffect(() => {
    histories.set(key, { ...(histories.get(key) ?? {}), messages });
    bottom.current?.scrollIntoView({ block: 'end' });
  }, [messages, key, live, progress]);

  /** One model turn, streamed: text appears as it is written. */
  function streamTurn(history: ChatMessage[], signal: AbortSignal): Promise<ChatTurnResult | undefined> {
    return api.chat(history, { onText: (d) => setLive((t) => t + d), onProgress: (m) => setProgress((p) => [...p.slice(-5), m]) }, signal);
  }

  async function send(text: string) {
    const t = text.trim();
    if (!t || busy || !project) return;
    setInput('');
    const snap = projectSnapshot(useStore.getState().project!);
    const h = histories.get(key);
    const context = h?.lastSnapshot === snap ? '<project_state>unchanged since my last message</project_state>' : `<project_state>\n${snap}\n</project_state>`;
    histories.set(key, { ...(h ?? { messages }), lastSnapshot: snap });
    let history: ChatMessage[] = [...messages, { role: 'user', text: t, context }];
    setMessages(history);
    setBusy(true);
    const ac = new AbortController();
    abort.current = ac;
    try {
      for (let step = 0; step < 30; step++) {
        setLive('');
        setProgress([]);
        const res = await streamTurn(history, ac.signal);
        if (!res) throw new Error('The assistant stopped unexpectedly.');
        history = [...history, res.message];
        setMessages(history);
        setLive('');
        if (res.finish === 'blocked') {
          toast('Gemini declined that request.', 'warn');
          break;
        }
        if (!res.message.calls.length) {
          if (res.finish === 'max_tokens') toast('The reply was cut off (too long).', 'warn');
          break;
        }
        const results: ChatToolResult[] = [];
        for (const c of res.message.calls) {
          setProgress((p) => [...p.slice(-5), describeTool(c.name, c.args)]);
          const out = await runTool(c.name, c.args);
          results.push({ id: c.id, name: c.name, content: out.content, ...(out.isError ? { isError: true } : {}) });
        }
        history = [...history, { role: 'tool', results }];
        setMessages(history);
      }
    } catch (e) {
      if ((e as Error).name !== 'AbortError') toast(`Assistant: ${(e as Error).message}`, 'error');
      // Nothing came back for this message: drop it and give the text back so it can simply be resent.
      if (history.length === messages.length + 1) {
        setMessages(messages);
        setInput(t);
        histories.set(key, { messages, lastSnapshot: h?.lastSnapshot });
        return;
      }
      // Keep the transcript valid: tool calls must be followed by their results.
      const last = history[history.length - 1];
      if (last?.role === 'assistant' && last.calls.length) {
        history = [...history, { role: 'tool', results: last.calls.map((c) => ({ id: c.id, name: c.name, content: 'Cancelled by the user.', isError: true })) }];
        setMessages(history);
      }
    } finally {
      setBusy(false);
      setLive('');
      setProgress([]);
    }
  }

  function toggleMic() {
    const W = window as unknown as { SpeechRecognition?: new () => SpeechRec; webkitSpeechRecognition?: new () => SpeechRec };
    const Ctor = W.SpeechRecognition ?? W.webkitSpeechRecognition;
    if (!Ctor) return toast('Voice input needs Chrome or Edge.', 'warn');
    if (listening) {
      rec.current?.stop();
      return;
    }
    const r = new Ctor();
    r.lang = 'en-ZA';
    r.interimResults = true;
    r.continuous = false;
    let finalText = '';
    r.onresult = (e) => {
      let interim = '';
      finalText = '';
      for (let i = 0; i < e.results.length; i++) {
        const res = e.results[i];
        if (res.isFinal) finalText += res[0].transcript;
        else interim += res[0].transcript;
      }
      setInput(finalText + interim);
    };
    r.onerror = (e) => {
      if (e.error !== 'no-speech') toast(`Voice: ${e.error}`, 'warn');
    };
    r.onend = () => {
      setListening(false);
      if (finalText.trim()) void send(finalText);
    };
    rec.current = r;
    setListening(true);
    r.start();
  }

  const view = messages.flatMap((m, i) => {
    if (m.role === 'user') return [<div key={i} className="msg user">{m.text}</div>];
    if (m.role === 'assistant')
      return [
        ...(m.text.trim() ? [<div key={`${i}-t`} className="msg bot">{m.text}</div>] : []),
        ...m.calls.map((c, j) => (
          <div key={`${i}-c${j}`} className="msg tool">
            <Wrench size={11} /> {describeTool(c.name, c.args)}
          </div>
        )),
      ];
    return m.results
      .filter((r) => r.isError)
      .map((r, j) => (
        <div key={`${i}-r${j}`} className="msg tool err">
          {r.content.slice(0, 300)}
        </div>
      ));
  });

  return (
    <aside className="chat">
      <div className="chat-head">
        <Bot size={16} /> <b>Design assistant</b>
        <span className="grow" />
        <button className="icon" title="New conversation" onClick={() => (setMessages([]), histories.set(key, { messages: [] }))}>
          <Plus size={15} />
        </button>
        <button className="icon" title="Close" onClick={() => setChatOpen(false)}>
          <X size={15} />
        </button>
      </div>
      <div className="chat-body">
        {!messages.length && (
          <div className="chat-empty">
            <p className="small">Ask or tell me anything about your system. I can add and wire equipment, find problems, explain why, suggest accessories and upgrades, and build equipment lists. Every change appears instantly and can be undone (Ctrl+Z).</p>
            {SUGGESTIONS.map((s) => (
              <button key={s} className="sugg" onClick={() => void send(s)}>
                {s}
              </button>
            ))}
          </div>
        )}
        {view}
        {live && <div className="msg bot">{live}</div>}
        {busy && (
          <div className="msg tool">
            <Loader2 size={12} className="spin" /> {progress[progress.length - 1] ?? 'Thinking…'}
          </div>
        )}
        <div ref={bottom} />
      </div>
      <div className="chat-input">
        <textarea
          rows={2}
          value={input}
          placeholder={listening ? 'Listening…' : 'e.g. "Plug the keyboard into a DI and run it to channel 5"'}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void send(input);
            }
          }}
        />
        <div className="chat-buttons">
          <button className={`icon${listening ? ' rec' : ''}`} title="Talk (voice prompt)" onClick={toggleMic}>
            {listening ? <MicOff size={16} /> : <Mic size={16} />}
          </button>
          {busy ? (
            <button className="icon" title="Stop" onClick={() => abort.current?.abort()}>
              <Square size={15} />
            </button>
          ) : (
            <button className="icon primary" title="Send" disabled={!input.trim()} onClick={() => void send(input)}>
              <Send size={15} />
            </button>
          )}
        </div>
      </div>
    </aside>
  );
}
