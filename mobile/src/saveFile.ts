/**
 * Entrega ao usuário um arquivo gerado pelo app (ex.: arquivo de playlists). O WebView não
 * baixa arquivos como o navegador: grava no cache do app e abre o "Compartilhar" do Android,
 * de onde dá para salvar no Drive, em Arquivos ou mandar por mensagem.
 */
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

export async function saveFile(name: string, content: string, _mimeType: string): Promise<void> {
  const { uri } = await Filesystem.writeFile({
    path: `share/${name}`,
    data: content,
    directory: Directory.Cache,
    encoding: Encoding.UTF8,
    recursive: true,
  });
  try {
    await Share.share({ title: name, files: [uri], dialogTitle: 'Salvar ou enviar o arquivo' });
  } catch (err) {
    // Fechar a janela sem escolher nada não é erro.
    if (/cancel/i.test(err instanceof Error ? err.message : String(err))) return;
    throw err;
  }
}
