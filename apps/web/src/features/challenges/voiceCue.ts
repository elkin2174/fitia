import { getSpanishVoices } from "../voice/BrowserFallback";

/** Aviso corto con la voz del navegador ("3", "2", "1", "¡Ya!", "¡Tiempo!"). Si no hay voz, no hace nada. */
export function speakCue(text: string): void {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    const voice = getSpanishVoices()[0];
    if (voice) utterance.voice = voice;
    utterance.lang = voice?.lang ?? "es-ES";
    utterance.rate = 1.1;
    window.speechSynthesis.speak(utterance);
  } catch {
    // La voz es un apoyo: el reto funciona igual sin ella.
  }
}

export function cancelCues(): void {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
  try {
    window.speechSynthesis.cancel();
  } catch {
    /* sin voz */
  }
}
