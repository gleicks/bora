package br.com.quembora.app;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.view.View;
import android.widget.RemoteViews;
import java.time.Instant;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.Locale;
import org.json.JSONException;
import org.json.JSONObject;

/** Próximo evento da pessoa, na tela inicial do celular. Quem busca é o Vigia; aqui só se mostra o que ele guardou. */
public final class Proximo extends AppWidgetProvider {
    static final String CHAVE = "proximo";
    /** Tem conta aberta, mas nada marcado. Vazio quer dizer que ninguém entrou. */
    static final String NADA = "nada";
    /** Os avisos usam o número deles, a partir de zero. Repetido, um toque abriria a página do outro. */
    private static final int PEDIDO = -1;
    // O mesmo fuso de todas as telas.
    private static final DateTimeFormatter QUANDO = DateTimeFormatter.ofPattern("EEE, dd/MM, HH:mm", new Locale("pt", "BR")).withZone(ZoneId.of("America/Sao_Paulo"));

    @Override
    public void onUpdate(Context c, AppWidgetManager m, int[] ids) {
        mostrar(c);
        Vigia.procurarAgora(c);
    }

    static boolean naTela(Context c) {
        return AppWidgetManager.getInstance(c).getAppWidgetIds(new ComponentName(c, Proximo.class)).length > 0;
    }

    /** Pergunta se a pessoa quer pôr na tela inicial. Falso quando o aplicativo que cuida dela não sabe perguntar. */
    static boolean oferecer(Context c) {
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        return m.isRequestPinAppWidgetSupported() && m.requestPinAppWidget(new ComponentName(c, Proximo.class), null, null);
    }

    static void guardar(Context c, String evento) {
        Principal.guardado(c).edit().putString(CHAVE, evento).apply();
        mostrar(c);
    }

    static void mostrar(Context c) {
        String guardado = Principal.guardado(c).getString(CHAVE, "");
        String quando = c.getString(R.string.proximo_evento);
        String titulo = c.getString(guardado.isEmpty() ? R.string.proximo_sem_conta : R.string.proximo_nada);
        String local = "";
        String caminho = "/";
        if (!guardado.isEmpty() && !guardado.equals(NADA)) {
            try {
                JSONObject e = new JSONObject(guardado);
                // O Android abrevia "sáb." com ponto. As telas do BORA, sem.
                String data = QUANDO.format(Instant.parse(e.getString("em"))).replace(".", "");
                quando = data.substring(0, 1).toUpperCase(Locale.ROOT) + data.substring(1);
                titulo = e.getString("titulo");
                local = e.optString("local");
                caminho = e.getString("para");
            } catch (JSONException | DateTimeParseException e) {
                // Guardado por outra versão: a próxima busca escreve de novo.
            }
        }
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.proximo);
        v.setTextViewText(R.id.quando, quando);
        v.setTextViewText(R.id.titulo, titulo);
        v.setTextViewText(R.id.local, local);
        v.setViewVisibility(R.id.local, local.isEmpty() ? View.GONE : View.VISIBLE);
        v.setOnClickPendingIntent(android.R.id.background, PendingIntent.getActivity(c, PEDIDO, Principal.em(c, caminho), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
        AppWidgetManager.getInstance(c).updateAppWidget(new ComponentName(c, Proximo.class), v);
    }
}
