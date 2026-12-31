'use client';
import { Button, cn } from '@nexzware/ui';
import { Mic, Square } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';

interface Rec { lang: string; interimResults: boolean; continuous: boolean; start: () => void; stop: () => void; abort: () => void; onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null; onend: (() => void) | null; onerror: ((e: { error: string }) => void) | null }
type W = { SpeechRecognition?: new () => Rec; webkitSpeechRecognition?: new () => Rec };
const NOTICE = 'nx-voice-ok';
/** Uses the browser's own speech recognition. Most browsers send the audio to their maker, so the user agrees once before the first use. */
export function VoiceButton({ lang, onText, onFinal, disabled }: { lang: string; onText: (t: string) => void; onFinal: (t: string) => void; disabled?: boolean }) {
  const [on, setOn] = useState(false), [ask, setAsk] = useState(false), [ok, setOk] = useState(true), rec = useRef<Rec | null>(null);
  useEffect(() => { const w = window as unknown as W; setOk(!!(w.SpeechRecognition ?? w.webkitSpeechRecognition)); return () => rec.current?.abort(); }, []);
  const start = () => {
    const w = window as unknown as W, C = w.SpeechRecognition ?? w.webkitSpeechRecognition; if (!C) return;
    const r = new C(); let last = ''; rec.current = r; r.lang = lang; r.interimResults = true; r.continuous = false;
    r.onresult = (e) => { last = Array.from(e.results).map((x) => x[0]!.transcript).join(' '); onText(last); };
    r.onerror = (e) => { if (e.error !== 'aborted') toast.error(e.error === 'not-allowed' ? 'Allow the microphone in your browser to speak a command.' : e.error === 'no-speech' ? 'I did not hear anything. Try again.' : 'Voice recognition is not available right now. Please type instead.'); };
    r.onend = () => { setOn(false); if (last.trim()) onFinal(last.trim()); }; r.start(); setOn(true);
  };
  const press = () => { if (on) rec.current?.stop(); else if (localStorage.getItem(NOTICE)) start(); else setAsk(true); };
  return <div className="relative"><Button size="icon" variant={on ? 'danger' : 'outline'} className={cn('size-11', on && 'animate-pulse')} disabled={disabled || !ok} aria-label={on ? 'Stop listening' : ok ? 'Speak a command' : 'Voice is not supported in this browser'} title={ok ? undefined : 'Voice needs Chrome, Edge or Safari'} onClick={press}>{on ? <Square className="size-4" /> : <Mic className="size-5" />}</Button>
    {ask && <div role="dialog" aria-label="Voice privacy" className="absolute right-0 bottom-14 z-20 w-72 rounded-xl border bg-card p-4 text-sm shadow-pop"><p>Your browser turns speech into text, and may send the audio to its maker (for example Google or Apple). Do not read out private contact details.</p><div className="mt-3 flex justify-end gap-2"><Button size="sm" variant="outline" onClick={() => setAsk(false)}>Not now</Button><Button size="sm" onClick={() => { localStorage.setItem(NOTICE, '1'); setAsk(false); start(); }}>Agree and speak</Button></div></div>}</div>;
}
