import { describe, expect, it } from 'vitest';
import { playlistCandidates } from './playlistCandidates';
import type { TrackDto } from './api';

const t = (id: number, downloadStatus: string) => ({ id, downloadStatus }) as unknown as TrackDto;

describe('playlistCandidates', () => {
  it('usa o status atual do cache em vez do snapshot', () => {
    const r = playlistCandidates([t(1, 'failed'), t(2, 'failed')], { '1': t(1, 'ready') }, []);
    expect(r.map((x) => x.downloadStatus)).toEqual(['ready', 'failed']);
  });

  it('esconde as faixas que já estão na playlist', () => {
    const r = playlistCandidates([t(1, 'ready'), t(2, 'ready')], {}, [2]);
    expect(r.map((x) => x.id)).toEqual([1]);
  });
});
