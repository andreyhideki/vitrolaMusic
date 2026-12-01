import { describe, expect, it } from 'vitest';
import { foldText, matchesText } from './format';

describe('foldText', () => {
  it('tira acentos e deixa em minúsculas', () => {
    expect(foldText('Canção Ação ÉÀÜ')).toBe('cancao acao eau');
  });
});

describe('matchesText', () => {
  it('ignora acentos e maiúsculas', () => {
    expect(matchesText('cancao', 'A Canção do Mar')).toBe(true);
    expect(matchesText('CANÇÃO', 'cancao')).toBe(true);
  });

  it('exige todas as palavras, em qualquer campo', () => {
    expect(matchesText('mar banda', 'Canção do Mar', 'Banda')).toBe(true);
    expect(matchesText('mar outra', 'Canção do Mar', 'Banda')).toBe(false);
  });

  it('aceita campos nulos ou ausentes', () => {
    expect(matchesText('banda', null, undefined, 'Banda')).toBe(true);
    expect(matchesText('banda', null, undefined)).toBe(false);
  });

  it('consulta vazia combina com tudo', () => {
    expect(matchesText('   ', 'qualquer')).toBe(true);
    expect(matchesText('')).toBe(true);
  });
});
