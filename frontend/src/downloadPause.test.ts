import { describe, expect, it } from 'vitest';
import { pauseMessage } from './downloadPause';

describe('aviso da pausa dos downloads', () => {
  const until = new Date(2026, 11, 26, 21, 30).getTime();

  it('mostra o horário de volta e quantas esperam', () => {
    expect(pauseMessage(until, 4)).toContain('Os downloads voltam às 21:30 (4 na fila).');
    expect(pauseMessage(until, 0)).toContain('às 21:30. Até lá');
  });
});
