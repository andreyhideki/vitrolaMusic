package app.vitrola.music;

import android.Manifest;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.webkit.WebView;
import java.lang.ref.WeakReference;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    /** Espera o sistema terminar de esconder a janela antes de marcar o WebView como visível. */
    private static final long WAKE_DELAY_MS = 1000;
    private static final long IDLE_RELEASE_MS = 30_000;

    private static WeakReference<MainActivity> current = new WeakReference<>(null);

    private final Handler handler = new Handler(Looper.getMainLooper());
    private boolean started;
    /** O WebView foi marcado como visível com o app fora da tela. */
    private boolean forcedVisible;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Plugins locais precisam ser registrados antes do super.onCreate (que cria o bridge).
        registerPlugin(VitrolaPlugin.class);
        registerPlugin(AudioOutputPlugin.class);
        registerPlugin(MediaPlugin.class);
        super.onCreate(savedInstanceState);

        // Serve as músicas baixadas com suporte real a Range (seek e crossfade).
        bridge.setWebViewClient(new MediaWebViewClient(bridge));

        // Com a tela apagada o WebView abre mão da prioridade do processo de renderização
        // (onde roda o JS e o <audio>), e o sistema o congela (no HyperOS/MIUI na hora),
        // mesmo com o serviço em primeiro plano ativo. Mantém a prioridade do app.
        if (Build.VERSION.SDK_INT >= 26) {
            bridge.getWebView().setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false);
        }

        current = new WeakReference<>(this);
        KeepAliveService.onStopped = () -> handler.post(this::releaseWebView);

        // Android 13+: a notificação do serviço em primeiro plano (tocando/baixando) precisa de permissão.
        if (Build.VERSION.SDK_INT >= 33
            && ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            ActivityCompat.requestPermissions(this, new String[] { Manifest.permission.POST_NOTIFICATIONS }, 1);
        }
    }

    @Override
    public void onStart() {
        super.onStart();
        started = true;
        forcedVisible = false;
    }

    /**
     * Com o app fora da tela (outro app aberto ou tela apagada), o WebView pausa o JavaScript
     * da página: a fila de downloads (api/src/services/downloader.ts) para no meio, mesmo com
     * o KeepAliveService ativo; só a música escapa, porque o Chromium não pausa página tocando
     * áudio. Enquanto o serviço roda (downloads ou música), diz ao WebView que a janela
     * continua visível, como o modo segundo plano dos plugins Cordova.
     */
    @Override
    public void onStop() {
        super.onStop();
        started = false;
        handler.postDelayed(() -> {
            if (KeepAliveService.isRunning()) forceVisible();
        }, WAKE_DELAY_MS);
    }

    private void forceVisible() {
        if (started || forcedVisible || bridge == null) return;
        bridge.getWebView().dispatchWindowVisibilityChanged(View.VISIBLE);
        forcedVisible = true;
    }

    /**
     * Um evento nativo precisa do JavaScript com o app fora da tela e o serviço parado
     * (ex.: ▶ no carro ou no fone depois de muito tempo pausado): acorda o WebView. Se em
     * 30 s nada tiver ligado o serviço (não passou a tocar), volta ao estado real.
     */
    static void wakeWebView() {
        MainActivity a = current.get();
        if (a == null) return;
        a.handler.post(a::forceVisible);
        a.handler.postDelayed(() -> {
            if (!KeepAliveService.isRunning()) a.releaseWebView();
        }, IDLE_RELEASE_MS);
    }

    /** O serviço parou com o app fora da tela: devolve ao WebView o estado real (economiza bateria). */
    private void releaseWebView() {
        if (!forcedVisible || started || bridge == null) return;
        bridge.getWebView().dispatchWindowVisibilityChanged(View.GONE);
        forcedVisible = false;
    }

    @Override
    public void onDestroy() {
        KeepAliveService.onStopped = null;
        handler.removeCallbacksAndMessages(null);
        super.onDestroy();
    }
}
