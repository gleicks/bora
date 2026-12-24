package br.com.quembora.app;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.DownloadManager;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ContentValues;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ApplicationInfo;
import android.graphics.Bitmap;
import android.graphics.Insets;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.CalendarContract;
import android.provider.MediaStore;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.inputmethod.InputMethodManager;
import android.webkit.CookieManager;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.SslErrorHandler;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;
import android.window.OnBackInvokedDispatcher;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Mostra o BORA do servidor que a pessoa escolheu. As telas vêm do servidor, então estão sempre na versão dele.
 * O aplicativo cuida do que a página não alcança: escolher o servidor, enviar foto, guardar arquivo, pôr na agenda e o botão de voltar.
 */
public final class Principal extends Activity {
    /** Domínio que o Google reserva para arquivos de dentro do aplicativo. Nunca vai para a rede. */
    private static final String INTERNO = "https://appassets.androidplatform.net";
    private static final String DEMO = INTERNO + "/demo/";
    private static final String CHAVE_SERVIDOR = "servidor";
    private static final int PEDIDO_ARQUIVO = 1;
    /** O que pode sair para outro aplicativo. O resto, como intent:, uma página poderia usar para abrir telas internas de outros. */
    private static final Set<String> PARA_FORA = Set.of("https", "http", "mailto", "tel", "sms", "geo", "whatsapp");
    private static final Map<String, String> TIPOS = Map.of(
        "html", "text/html", "js", "text/javascript", "css", "text/css", "json", "application/json", "webp", "image/webp",
        "png", "image/png", "woff2", "font/woff2", "webmanifest", "application/manifest+json", "txt", "text/plain", "md", "text/plain");

    private final ExecutorService rede = Executors.newSingleThreadExecutor();
    private SharedPreferences guardado;
    private WebView web;
    private View escolha;
    private View falha;
    private ProgressBar progresso;
    private EditText endereco;
    private TextView aviso;
    private Button continuar;
    /** Servidor aberto agora, que pode ser a demonstração. */
    private String origem = "";
    private boolean limparHistorico;
    private boolean falhou;
    private ValueCallback<Uri[]> esperandoArquivo;
    private Uri foto;

    @Override
    protected void onCreate(Bundle estado) {
        super.onCreate(estado);
        setContentView(R.layout.principal);
        guardado = getPreferences(MODE_PRIVATE);
        escolha = findViewById(R.id.escolha);
        falha = findViewById(R.id.falha);
        progresso = findViewById(R.id.progresso);
        endereco = findViewById(R.id.endereco);
        aviso = findViewById(R.id.aviso);
        continuar = findViewById(R.id.continuar);
        afastarDasBordas();
        criarPagina();

        continuar.setOnClickListener(v -> procurar());
        endereco.setOnEditorActionListener((v, acao, tecla) -> { procurar(); return true; });
        findViewById(R.id.demo).setOnClickListener(v -> abrir(DEMO));
        findViewById(R.id.trocar).setOnClickListener(v -> mostrarEscolha());
        findViewById(R.id.tentar).setOnClickListener(v -> { falha.setVisibility(View.GONE); web.reload(); });
        if (Build.VERSION.SDK_INT >= 33) getOnBackInvokedDispatcher().registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::voltar);

        String servidor = guardado.getString(CHAVE_SERVIDOR, "");
        String antes = estado == null ? "" : estado.getString("origem", "");
        if (!antes.isEmpty() && web.restoreState(estado) != null) origem = antes;
        else if (!servidor.isEmpty()) abrir(servidor + "/");
        else mostrarEscolha();
    }

    @Override
    protected void onSaveInstanceState(Bundle estado) {
        super.onSaveInstanceState(estado);
        if (escolha.getVisibility() == View.VISIBLE) return;
        estado.putString("origem", origem);
        web.saveState(estado);
    }

    // Pausar e continuar avisa a página, que busca os dados novos ao voltar.
    @Override
    protected void onPause() {
        web.onPause();
        CookieManager.getInstance().flush();
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
    }

    @Override
    protected void onDestroy() {
        rede.shutdownNow();
        web.destroy();
        super.onDestroy();
    }

    /** As telas novas do Android desenham por baixo da barra de cima, da de baixo, da câmera e do teclado. */
    private void afastarDasBordas() {
        View raiz = findViewById(R.id.raiz);
        if (Build.VERSION.SDK_INT < 30) {
            raiz.setFitsSystemWindows(true);
            return;
        }
        getWindow().setDecorFitsSystemWindows(false);
        raiz.setOnApplyWindowInsetsListener((v, i) -> {
            Insets b = i.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
            v.setPadding(b.left, b.top, b.right, b.bottom);
            return WindowInsets.CONSUMED;
        });
    }

    // Página

    @SuppressLint("SetJavaScriptEnabled")
    private void criarPagina() {
        web = new WebView(this);
        ((ViewGroup) findViewById(R.id.pagina)).addView(web, new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        // A página usa este nome para saber que está no aplicativo. Veja NO_APP em src/links.ts.
        s.setUserAgentString(s.getUserAgentString() + " BoraApp/1");
        WebView.setWebContentsDebuggingEnabled(deTeste());
        web.setWebViewClient(new Navegacao());
        web.setWebChromeClient(new Janelas());
        web.setDownloadListener((url, navegador, disposicao, tipo, tamanho) -> baixar(Uri.parse(url), tipo));
    }

    private boolean deTeste() {
        return (getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
    }

    private void abrir(String url) {
        origem = Endereco.origem(Uri.parse(url));
        limparHistorico = true;
        falhou = false;
        escolha.setVisibility(View.GONE);
        falha.setVisibility(View.GONE);
        esconderTeclado();
        web.setVisibility(View.VISIBLE);
        web.loadUrl(url);
    }

    private void mostrarEscolha() {
        web.stopLoading();
        String servidor = guardado.getString(CHAVE_SERVIDOR, "");
        endereco.setText(servidor.isEmpty() ? getString(R.string.servidor_sugerido) : servidor.replaceFirst("^https://", ""));
        aviso.setVisibility(View.GONE);
        falha.setVisibility(View.GONE);
        progresso.setVisibility(View.GONE);
        web.setVisibility(View.GONE);
        escolha.setVisibility(View.VISIBLE);
    }

    private void mostrarFalha(int texto) {
        falhou = true;
        ((TextView) findViewById(R.id.motivo)).setText(getString(texto, Uri.parse(origem).getHost()));
        falha.setVisibility(View.VISIBLE);
    }

    private void avisar(String texto) {
        aviso.setText(texto);
        aviso.setVisibility(View.VISIBLE);
    }

    private void esconderTeclado() {
        getSystemService(InputMethodManager.class).hideSoftInputFromWindow(endereco.getWindowToken(), 0);
    }

    // Servidor

    /** Só guarda o endereço depois que o BORA responde nele. */
    private void procurar() {
        if (!continuar.isEnabled()) return;
        Uri u = Endereco.ler(endereco.getText().toString(), deTeste());
        if (u == null) {
            avisar(getString(R.string.endereco_invalido));
            return;
        }
        aviso.setVisibility(View.GONE);
        esconderTeclado();
        ocupar(true);
        rede.execute(() -> {
            String achado = null;
            int motivo = R.string.nao_e_bora;
            try {
                achado = responde(Endereco.origem(u));
            } catch (IOException e) {
                motivo = R.string.erro_conexao;
            }
            String servidor = achado;
            String erro = getString(motivo, u.getHost());
            runOnUiThread(() -> {
                if (isDestroyed()) return;
                ocupar(false);
                if (servidor == null) {
                    avisar(erro);
                    return;
                }
                guardado.edit().putString(CHAVE_SERVIDOR, servidor).apply();
                String caminho = u.getEncodedPath() == null || u.getEncodedPath().isEmpty() ? "/" : u.getEncodedPath();
                abrir(servidor + caminho);
            });
        });
    }

    private void ocupar(boolean sim) {
        continuar.setEnabled(!sim);
        continuar.setAlpha(sim ? 0.6f : 1);
        continuar.setText(sim ? R.string.procurando : R.string.continuar);
    }

    /** Origem final do servidor, já seguindo redirecionamentos, ou null se não for um BORA. */
    private static String responde(String servidor) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(servidor + "/api/saude").openConnection();
        try {
            c.setConnectTimeout(10_000);
            c.setReadTimeout(10_000);
            if (c.getResponseCode() != 200) return null;
            byte[] corpo = new byte[256];
            int lidos = 0;
            try (InputStream i = c.getInputStream()) {
                for (int n; lidos < corpo.length && (n = i.read(corpo, lidos, corpo.length - lidos)) > 0; ) lidos += n;
            }
            boolean bora = new String(corpo, 0, lidos, StandardCharsets.UTF_8).replace(" ", "").contains("\"ok\":true");
            return bora ? Endereco.origem(Uri.parse(c.getURL().toString())) : null;
        } finally {
            c.disconnect();
        }
    }

    // Voltar

    /** Fecha a janela aberta na página, depois volta uma tela e, na primeira, sai. */
    private void voltar() {
        if (escolha.getVisibility() == View.VISIBLE) {
            boolean temPagina = !origem.isEmpty() && web.getUrl() != null && !falhou;
            if (!temPagina) {
                finish();
                return;
            }
            escolha.setVisibility(View.GONE);
            web.setVisibility(View.VISIBLE);
            return;
        }
        if (falha.getVisibility() == View.VISIBLE) {
            finish();
            return;
        }
        web.evaluateJavascript("(() => { const d = [...document.querySelectorAll('dialog[open]')].pop(); d?.close(); return Boolean(d); })()", fechou -> {
            if ("true".equals(fechou) || isDestroyed()) return;
            if (web.canGoBack()) web.goBack();
            else finish();
        });
    }

    /** Até o Android 12. Depois dele, quem chama voltar() é o registro feito em onCreate. */
    @Override
    @SuppressLint("GestureBackNavigation")
    public void onBackPressed() {
        voltar();
    }

    // Outros aplicativos

    private void abrirFora(Intent i) {
        try {
            startActivity(i);
        } catch (ActivityNotFoundException | SecurityException e) {
            Toast.makeText(this, R.string.sem_aplicativo, Toast.LENGTH_LONG).show();
        }
    }

    /** Endereços bora:, escritos pelas telas em src/links.ts. */
    private void comando(Uri u) {
        if ("servidor".equals(u.getHost())) {
            mostrarEscolha();
        } else if ("agenda".equals(u.getHost())) {
            long inicio;
            long fim;
            try {
                inicio = Long.parseLong(String.valueOf(u.getQueryParameter("inicio")));
                fim = Long.parseLong(String.valueOf(u.getQueryParameter("fim")));
            } catch (NumberFormatException e) {
                return;
            }
            abrirFora(new Intent(Intent.ACTION_INSERT, CalendarContract.Events.CONTENT_URI)
                .putExtra(CalendarContract.Events.TITLE, u.getQueryParameter("titulo"))
                .putExtra(CalendarContract.Events.EVENT_LOCATION, u.getQueryParameter("local"))
                .putExtra(CalendarContract.Events.DESCRIPTION, u.getQueryParameter("mapa"))
                .putExtra(CalendarContract.EXTRA_EVENT_BEGIN_TIME, inicio)
                .putExtra(CalendarContract.EXTRA_EVENT_END_TIME, fim));
        }
    }

    /** Comprovante em PDF, que a página não sabe mostrar. Leva a sessão junto, só para o próprio servidor. */
    private void baixar(Uri u, String tipo) {
        if (!Endereco.origem(u).equals(origem) || origem.equals(INTERNO)) return;
        String nome = "comprovante-" + System.currentTimeMillis() + ("application/pdf".equals(tipo) ? ".pdf" : "");
        DownloadManager.Request r = new DownloadManager.Request(u)
            .setMimeType(tipo)
            .setTitle(nome)
            .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
        String sessao = CookieManager.getInstance().getCookie(u.toString());
        if (sessao != null) r.addRequestHeader("Cookie", sessao);
        // Antes do Android 10, a pasta Downloads pedia uma permissão a mais.
        if (Build.VERSION.SDK_INT >= 29) r.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, nome);
        else r.setDestinationInExternalFilesDir(this, Environment.DIRECTORY_DOWNLOADS, nome);
        getSystemService(DownloadManager.class).enqueue(r);
        Toast.makeText(this, R.string.baixando, Toast.LENGTH_LONG).show();
    }

    // Enviar arquivo

    private Intent camera() {
        // Antes do Android 10, guardar a foto pedia uma permissão a mais. Lá, a câmera fica de fora da lista.
        if (Build.VERSION.SDK_INT < 29) return null;
        Intent c = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
        if (c.resolveActivity(getPackageManager()) == null) return null;
        ContentValues v = new ContentValues();
        v.put(MediaStore.Images.Media.DISPLAY_NAME, "bora-" + System.currentTimeMillis() + ".jpg");
        v.put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg");
        foto = getContentResolver().insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, v);
        if (foto == null) return null;
        c.putExtra(MediaStore.EXTRA_OUTPUT, foto).setClipData(ClipData.newRawUri("", foto));
        return c.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
    }

    private void entregarArquivo(Uri[] escolhido) {
        if (esperandoArquivo != null) esperandoArquivo.onReceiveValue(escolhido);
        esperandoArquivo = null;
        // A foto que ninguém tirou deixaria um registro vazio na galeria.
        if (foto != null && (escolhido == null || !foto.equals(escolhido[0]))) getContentResolver().delete(foto, null, null);
        foto = null;
    }

    @Override
    protected void onActivityResult(int pedido, int resultado, Intent dados) {
        super.onActivityResult(pedido, resultado, dados);
        if (pedido != PEDIDO_ARQUIVO) return;
        if (resultado != RESULT_OK) entregarArquivo(null);
        else if (dados != null && dados.getData() != null) entregarArquivo(new Uri[] {dados.getData()});
        else entregarArquivo(foto == null ? null : new Uri[] {foto});
    }

    private final class Janelas extends WebChromeClient {
        @Override
        public void onProgressChanged(WebView v, int quanto) {
            progresso.setProgress(quanto);
            progresso.setVisibility(quanto < 100 && escolha.getVisibility() != View.VISIBLE ? View.VISIBLE : View.GONE);
        }

        @Override
        public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> resposta, FileChooserParams pedido) {
            entregarArquivo(null);
            esperandoArquivo = resposta;
            Intent arquivos = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
                .putExtra(Intent.EXTRA_MIME_TYPES, new String[] {"image/*", "application/pdf"});
            Intent lista = Intent.createChooser(arquivos, getString(R.string.enviar_arquivo));
            Intent camera = camera();
            if (camera != null) lista.putExtra(Intent.EXTRA_INITIAL_INTENTS, new Intent[] {camera});
            try {
                startActivityForResult(lista, PEDIDO_ARQUIVO);
            } catch (ActivityNotFoundException e) {
                entregarArquivo(null);
                Toast.makeText(Principal.this, R.string.sem_aplicativo, Toast.LENGTH_LONG).show();
            }
            return true;
        }
    }

    private final class Navegacao extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest pedido) {
            Uri u = pedido.getUrl();
            if ("bora".equals(u.getScheme())) {
                comando(u);
                return true;
            }
            if (Endereco.origem(u).equals(origem)) {
                // Na demonstração, "voltar ao site" é voltar para a escolha do servidor.
                if (!origem.equals(INTERNO) || u.toString().startsWith(DEMO)) return false;
                mostrarEscolha();
                return true;
            }
            if (u.getScheme() != null && PARA_FORA.contains(u.getScheme())) abrirFora(new Intent(Intent.ACTION_VIEW, u).addCategory(Intent.CATEGORY_BROWSABLE));
            return true;
        }

        @Override
        public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest pedido) {
            Uri u = pedido.getUrl();
            if (!INTERNO.equals(Endereco.origem(u))) return null;
            String caminho = String.valueOf(u.getPath()).substring(1);
            if (caminho.endsWith("/")) caminho += "index.html";
            String tipo = TIPOS.getOrDefault(caminho.substring(caminho.lastIndexOf('.') + 1), "application/octet-stream");
            try {
                return new WebResourceResponse(tipo, "utf-8", getAssets().open(caminho));
            } catch (IOException e) {
                return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", null, new ByteArrayInputStream(new byte[0]));
            }
        }

        @Override
        public void onPageStarted(WebView v, String url, Bitmap icone) {
            falhou = false;
        }

        @Override
        public void onPageFinished(WebView v, String url) {
            if (!falhou) falha.setVisibility(View.GONE);
            // Sem isto, voltar levaria ao servidor anterior.
            if (limparHistorico) v.clearHistory();
            limparHistorico = false;
        }

        @Override
        public void onReceivedError(WebView v, WebResourceRequest pedido, WebResourceError erro) {
            if (pedido.isForMainFrame()) mostrarFalha(R.string.erro_conexao);
        }

        @Override
        public void onReceivedHttpError(WebView v, WebResourceRequest pedido, WebResourceResponse r) {
            // O BORA tem telas próprias de erro. Estas vêm do que fica na frente dele, quando ele não responde.
            if (pedido.isForMainFrame() && r.getStatusCode() >= 502) mostrarFalha(R.string.erro_fora);
        }

        @Override
        public void onReceivedSslError(WebView v, SslErrorHandler h, SslError erro) {
            h.cancel();
            mostrarFalha(R.string.erro_certificado);
        }

        /** O Android encerra a página quando falta memória. Sem isto, o aplicativo fecharia junto. */
        @Override
        public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
            String url = v.getUrl();
            ((ViewGroup) v.getParent()).removeView(v);
            v.destroy();
            criarPagina();
            if (url != null && Endereco.origem(Uri.parse(url)).equals(origem)) abrir(url);
            else mostrarEscolha();
            return true;
        }
    }
}
