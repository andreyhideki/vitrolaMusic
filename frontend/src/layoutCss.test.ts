import { describe, expect, it } from 'vitest';
// O frontend não tem @types/node, e `?raw` de CSS vem vazio no vitest: lê os arquivos pelo fs.
// @ts-ignore
const { readFileSync } = (await import('node:fs')) as { readFileSync: (u: URL, enc: string) => string };
const css = readFileSync(new URL('./styles.css', import.meta.url), 'utf8');
const app = readFileSync(new URL('./App.tsx', import.meta.url), 'utf8');

describe('teclado aberto × player (A1, A4, A7)', () => {
  it('esconde o player e zera --player-h, sem depender de breakpoint (tablet em paisagem)', () => {
    expect(css).toMatch(/\.app\.keyboard-open\s*\{\s*--player-h:\s*0px;\s*\}/);
    expect(css).toMatch(/\.app\.keyboard-open \.player\s*\{\s*display:\s*none;\s*\}/);
    // a regra fica fora de qualquer @media: o bloco de comentário + regras vem antes do "Tablet"
    const idx = css.indexOf('.app.keyboard-open { --player-h');
    const before = css.slice(0, idx).replace(/\/\*[\s\S]*?\*\//g, '');
    const opened = (before.match(/@media[^{]*\{/g) ?? []).length;
    // conta chaves: fora de @media, o saldo de { } até aqui é zero
    const bal = [...before].reduce((n, c) => n + (c === '{' ? 1 : c === '}' ? -1 : 0), 0);
    expect(bal, `regra dentro de bloco aberto (${opened} @media antes)`).toBe(0);
  });

  it('avisos e prompt do PWA descem para a borda inferior com o teclado aberto', () => {
    expect(css).toMatch(/\.app\.keyboard-open \.notice-stack,\s*\n\.app\.keyboard-open \.pwa-toast\s*\{\s*bottom:/);
  });

  it('o App liga o hook em telas de toque ou não-desktop e aplica a classe', () => {
    expect(app).toMatch(/useKeyboardOpen\(screen !== 'desktop' \|\| touch\)/);
    expect(app).toContain("keyboardOpen ? 'keyboard-open' : ''");
  });

  it('o player é só escondido: o <audio> continua montado (usePlayerAudio fora do JSX condicional)', () => {
    expect(app).not.toMatch(/keyboardOpen\s*&&\s*<PlayerBar/);
    expect(app).not.toMatch(/!keyboardOpen\s*&&/);
  });
});

describe('linha de faixa com falha no celular (A9)', () => {
  it('"Tentar de novo" vira ícone ↻ de 40px e o rótulo some até 640px', () => {
    expect(css).toMatch(/\.track \.retry-btn \.retry-icon\s*\{\s*display:\s*none;\s*\}/);
    expect(css).toMatch(/@media \(max-width: 640px\)\s*\{\s*\.track \.retry-btn \.retry-icon\s*\{\s*display:\s*inline/);
    const mobile = css.slice(css.indexOf('/* Mobile: menu em gaveta'));
    expect(mobile).toMatch(/\.track \.retry-btn\s*\{[^}]*width:\s*40px;[^}]*height:\s*40px/);
    expect(mobile).toMatch(/\.track \.retry-btn \.retry-label\s*\{\s*display:\s*none;\s*\}/);
  });
});
