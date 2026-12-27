import { describe, expect, it } from 'vitest';
import { pauseMessage } from './downloadPause';

describe('aviso da pausa dos downloads', () => {
  const until = new Date(2026, 11, 26, 21, 30).getTime();

  it('mostra o horário de volta', () => {
    expect(pauseMessage(until)).toBe('O YouTube limitou a rede. Downloads voltam às 21:30.');
  });
});
