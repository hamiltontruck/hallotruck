import com.android.apksig.ApkSigner;
import com.android.apksig.ApkVerifier;
import java.io.File;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.security.PrivateKey;
import java.security.cert.X509Certificate;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;

/** Sign locally with an operator-owned private test key; never commit a keystore. */
public final class CustomerPreviewSigner {
    public static void main(String[] args) throws Exception {
        File output;
        if (args.length == 2 && args[0].equals("--verify")) {
            output = new File(args[1]);
        } else {
            if (args.length != 5) throw new IllegalArgumentException("input.apk output.apk keystore.p12 password-file alias OR --verify apk");
            char[] password = Files.readString(Path.of(args[3])).trim().toCharArray();
            KeyStore store = KeyStore.getInstance("PKCS12");
            try (var input = Files.newInputStream(Path.of(args[2]))) { store.load(input, password); }
            PrivateKey key = (PrivateKey) store.getKey(args[4], password);
            List<X509Certificate> certificates = new ArrayList<>();
            for (var certificate : store.getCertificateChain(args[4])) certificates.add((X509Certificate) certificate);
            var signer = new ApkSigner.SignerConfig.Builder("HALLO Shipper Test", key, certificates).build();
            output = new File(args[1]);
            new ApkSigner.Builder(List.of(signer)).setInputApk(new File(args[0])).setOutputApk(output)
                .setV1SigningEnabled(true).setV2SigningEnabled(true).setV3SigningEnabled(true)
                .setV4SigningEnabled(false).build().sign();
            java.util.Arrays.fill(password, '\0');
        }
        var result = new ApkVerifier.Builder(output).build().verify();
        if (!result.isVerified()) throw new IllegalStateException("APK signature verification failed: " + result.getErrors());
        if (result.getSignerCertificates().size() != 1) throw new IllegalStateException("Expected one signing identity");
        String certificate = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(result.getSignerCertificates().get(0).getEncoded()));
        System.out.println("Verified APK; certificate SHA-256: " + certificate);
    }
}
