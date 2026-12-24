package br.com.quembora.app;

import android.net.Uri;
import java.util.Locale;

/** Contas com endereços, sem tela nem rede. */
final class Endereco {
    private Endereco() {}

    /** Protocolo, domínio e porta, sem barra no fim. */
    static String origem(Uri u) {
        String host = u.getHost() == null ? "" : u.getHost().toLowerCase(Locale.ROOT);
        return u.getScheme() + "://" + host + (u.getPort() == -1 ? "" : ":" + u.getPort());
    }

    /** Entende "app.exemplo.com.br", o endereço completo e um link pessoal colado inteiro. Devolve null se não for um endereço. */
    static Uri ler(String texto, boolean semHttps) {
        String t = texto.trim();
        if (t.isEmpty() || t.matches(".*\\s.*")) return null;
        int fim = t.indexOf("://");
        String protocolo = fim < 0 ? "https" : t.substring(0, fim).toLowerCase(Locale.ROOT);
        if (!protocolo.equals("https") && !protocolo.equals("http")) return null;
        if (!semHttps) protocolo = "https";
        Uri u = Uri.parse(protocolo + "://" + (fim < 0 ? t : t.substring(fim + 3)));
        String host = u.getHost();
        // Usuário antes do arroba serve para disfarçar o domínio de verdade.
        if (host == null || u.getUserInfo() != null) return null;
        return host.matches("[\\p{L}\\p{N}]([\\p{L}\\p{N}.-]*[\\p{L}\\p{N}])?") && (host.contains(".") || host.equals("localhost")) ? u : null;
    }
}
