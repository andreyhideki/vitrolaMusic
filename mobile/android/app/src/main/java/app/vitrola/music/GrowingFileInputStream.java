package app.vitrola.music;

import java.io.File;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.io.InputStream;
import java.io.RandomAccessFile;

/**
 * Lê um arquivo que o yt-dlp ainda está baixando, para tocar a música antes do fim do download.
 *
 * O yt-dlp grava em {@code <arquivo>.part} e renomeia para {@code <arquivo>} ao terminar; o arquivo já
 * aberto continua valendo depois disso. Ao alcançar o que foi baixado, {@link #read} espera chegar mais.
 * Só desiste (erro no player) se o arquivo passar {@code stallTimeoutMs} sem mudar de tamanho: a folga
 * cobre as novas tentativas do download, que continuam o mesmo {@code .part}.
 *
 * Sem classes do Android de propósito: dá para testar em qualquer JVM.
 */
final class GrowingFileInputStream extends InputStream {

    private static final long POLL_MS = 100;

    private final RandomAccessFile file;
    /** Um byte depois do último a entregar. */
    private final long end;
    private final long stallTimeoutMs;
    private long pos;
    private volatile boolean closed;

    /**
     * @param target nome final do arquivo (sem {@code .part})
     * @param start primeiro byte a entregar
     * @param end um byte depois do último a entregar (até o tamanho total previsto)
     */
    GrowingFileInputStream(File target, long start, long end, long stallTimeoutMs) throws IOException {
        this.file = open(target);
        this.pos = start;
        this.end = end;
        this.stallTimeoutMs = stallTimeoutMs;
    }

    private static RandomAccessFile open(File target) throws IOException {
        File part = new File(target.getPath() + ".part");
        try {
            return new RandomAccessFile(part, "r");
        } catch (FileNotFoundException e) {
            // Já terminou (ou acabou de ser renomeado).
            return new RandomAccessFile(target, "r");
        }
    }

    @Override
    public int read() throws IOException {
        byte[] one = new byte[1];
        return read(one, 0, 1) < 0 ? -1 : one[0] & 0xff;
    }

    @Override
    public int read(byte[] buf, int off, int len) throws IOException {
        if (len == 0) return 0;
        if (pos >= end) return -1;
        long lastSize = -1;
        long lastChange = System.nanoTime();
        while (true) {
            if (closed) throw new IOException("Leitura encerrada");
            long size = file.length();
            if (size > pos) {
                file.seek(pos);
                int n = file.read(buf, off, (int) Math.min(len, Math.min(size, end) - pos));
                if (n > 0) {
                    pos += n;
                    return n;
                }
            }
            long now = System.nanoTime();
            if (size != lastSize) {
                lastSize = size;
                lastChange = now;
            } else if ((now - lastChange) / 1_000_000 > stallTimeoutMs) {
                throw new IOException("O download parou antes do fim da música");
            }
            try {
                Thread.sleep(POLL_MS);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                throw new IOException("Leitura interrompida", e);
            }
        }
    }

    /** Só muda a posição (não espera o trecho pulado): o WebView usa isto para chegar ao início do Range. */
    @Override
    public long skip(long n) {
        long skipped = Math.max(0, Math.min(n, end - pos));
        pos += skipped;
        return skipped;
    }

    /**
     * Tudo o que falta entregar, mesmo o que ainda não foi baixado: o WebView calcula o tamanho da
     * resposta por este valor. Com só o que já chegou, a música terminaria no meio.
     */
    @Override
    public int available() {
        return (int) Math.min(Integer.MAX_VALUE, end - pos);
    }

    @Override
    public void close() throws IOException {
        closed = true;
        file.close();
    }
}
