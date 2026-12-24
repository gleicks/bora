package br.com.quembora.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.content.SharedPreferences;
import android.net.Network;
import android.os.Build;
import android.webkit.CookieManager;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.format.DateTimeParseException;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Procura avisos novos e o próximo evento com o aplicativo fechado. Pergunta direto ao servidor da pessoa, sem serviço de terceiros. */
public final class Vigia extends JobService {
    private static final String CANAL = "avisos";
    /** Número do último aviso que já foi para a tela do celular. */
    private static final String CHAVE_ULTIMO = "ultimo_aviso";
    private static final int DE_TEMPOS_EM_TEMPOS = 1;
    private static final int AGORA = 2;
    /** O menor intervalo que o Android aceita. */
    private static final long INTERVALO = 15 * 60_000L;

    static void ligar(Context c) {
        c.getSystemService(NotificationManager.class).createNotificationChannel(new NotificationChannel(CANAL, c.getString(R.string.canal_avisos), NotificationManager.IMPORTANCE_DEFAULT));
        JobScheduler tarefas = c.getSystemService(JobScheduler.class);
        if (tarefas.getPendingJob(DE_TEMPOS_EM_TEMPOS) == null) tarefas.schedule(tarefa(c, DE_TEMPOS_EM_TEMPOS).setPeriodic(INTERVALO).setPersisted(true).build());
    }

    /** Uma busca fora de hora, quando a pessoa acabou de mudar alguma coisa. */
    static void procurarAgora(Context c) {
        c.getSystemService(JobScheduler.class).schedule(tarefa(c, AGORA).build());
    }

    private static JobInfo.Builder tarefa(Context c, int id) {
        return new JobInfo.Builder(id, new ComponentName(c, Vigia.class)).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY);
    }

    /** Outro servidor é outra conta: o que valia para o anterior não vale mais. */
    static void esquecer(Context c) {
        Principal.guardado(c).edit().remove(CHAVE_ULTIMO).remove(Proximo.CHAVE).apply();
        Proximo.mostrar(c);
    }

    @Override
    public boolean onStartJob(JobParameters p) {
        String servidor = Principal.guardado(this).getString(Principal.CHAVE_SERVIDOR, "");
        boolean avisa = getSystemService(NotificationManager.class).areNotificationsEnabled();
        if (servidor.isEmpty() || !(avisa || Proximo.naTela(this))) return false;
        // A sessão é a mesma da página. Quem saiu da conta não tem o cookie.
        String sessao = CookieManager.getInstance().getCookie(servidor);
        if (sessao == null) {
            Proximo.guardar(this, "");
            return false;
        }
        Network rede = Build.VERSION.SDK_INT >= 28 ? p.getNetwork() : null;
        new Thread(() -> {
            try {
                procurar(rede, servidor, sessao, avisa);
            } catch (IOException | JSONException e) {
                // Sem conexão ou fora do ar: a próxima busca tenta de novo.
            }
            jobFinished(p, false);
        }).start();
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters p) {
        return false;
    }

    private void procurar(Network rede, String servidor, String sessao, boolean avisa) throws IOException, JSONException {
        SharedPreferences guardado = Principal.guardado(this);
        URL u = new URL(servidor + "/api/avisos/novos?depois=" + guardado.getLong(CHAVE_ULTIMO, 0));
        HttpURLConnection c = (HttpURLConnection) (rede == null ? u.openConnection() : rede.openConnection(u));
        String corpo;
        try {
            c.setConnectTimeout(15_000);
            c.setReadTimeout(15_000);
            // Seguir um redirecionamento levaria a sessão para outro endereço.
            c.setInstanceFollowRedirects(false);
            c.setRequestProperty("Cookie", sessao);
            int resposta = c.getResponseCode();
            if (resposta == 401) Proximo.guardar(this, "");
            if (resposta != 200) return;
            corpo = corpo(c, 64 * 1024);
        } finally {
            c.disconnect();
        }
        // Enquanto a resposta vinha, a pessoa pode ter trocado de servidor.
        if (!servidor.equals(guardado.getString(Principal.CHAVE_SERVIDOR, ""))) return;
        JSONObject r = new JSONObject(corpo);
        Proximo.guardar(this, r.isNull("proximo") ? Proximo.NADA : r.getJSONObject("proximo").toString());
        if (!avisa) return;
        // Vêm do mais novo para o mais antigo. Mostrados ao contrário, o mais novo fica em cima.
        JSONArray avisos = r.getJSONArray("avisos");
        NotificationManager tela = getSystemService(NotificationManager.class);
        int total = tela.getActiveNotifications().length + avisos.length();
        for (int i = avisos.length() - 1; i >= 0; i--) {
            JSONObject a = avisos.getJSONObject(i);
            int id = a.getInt("id");
            tela.notify(id, aviso(id, a));
        }
        // Mais de um vira um grupo. Tocar no grupo fechado abre a lista inteira.
        if (avisos.length() == 0) return;
        if (total > 1) tela.notify(0, base(0, "/avisos").setGroupSummary(true).build());
        guardado.edit().putLong(CHAVE_ULTIMO, avisos.getJSONObject(0).getLong("id")).apply();
    }

    /** O começo da resposta, até o limite. O que passar dele não interessa. */
    static String corpo(HttpURLConnection c, int limite) throws IOException {
        byte[] b = new byte[limite];
        int lidos = 0;
        try (InputStream i = c.getInputStream()) {
            for (int n; lidos < limite && (n = i.read(b, lidos, limite - lidos)) > 0; ) lidos += n;
        }
        return new String(b, 0, lidos, StandardCharsets.UTF_8);
    }

    private Notification.Builder base(int id, String caminho) {
        return new Notification.Builder(this, CANAL)
            .setSmallIcon(R.drawable.aviso)
            .setColor(getColor(R.color.caneta))
            .setAutoCancel(true)
            .setGroup(CANAL)
            .setContentIntent(PendingIntent.getActivity(this, id, Principal.em(this, caminho), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
    }

    private Notification aviso(int id, JSONObject a) throws JSONException {
        String texto = a.getString("texto");
        long quando;
        try {
            quando = Instant.parse(a.getString("em")).toEpochMilli();
        } catch (DateTimeParseException e) {
            quando = System.currentTimeMillis();
        }
        return base(id, a.getString("para"))
            .setContentTitle(a.getString("titulo"))
            .setContentText(texto)
            .setStyle(new Notification.BigTextStyle().bigText(texto))
            .setWhen(quando)
            .setShowWhen(true)
            .build();
    }
}
