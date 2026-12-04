import java.io.InputStream;
import java.security.MessageDigest;
import java.util.HexFormat;
import java.util.HashSet;
import java.util.jar.JarFile;

/** Verify every bundle payload entry, not just the presence of META-INF signatures. */
public class VerifyAndroidBundle {
    public static void main(String[] args) throws Exception {
        if (args.length != 2) throw new IllegalArgumentException("Expected bundle path and certificate SHA-256");
        var seen = new HashSet<String>();
        int payloadCount = 0;
        try (var jar = new JarFile(args[0], true)) {
            var entries = jar.entries();
            while (entries.hasMoreElements()) {
                var entry = entries.nextElement();
                var name = entry.getName();
                if (!seen.add(name)) throw new SecurityException("Duplicate bundle entry");
                if (entry.isDirectory() || name.startsWith("META-INF/")) continue;
                try (InputStream input = jar.getInputStream(entry)) {
                    input.transferTo(java.io.OutputStream.nullOutputStream());
                }
                var signers = entry.getCodeSigners();
                if (signers == null || signers.length != 1) throw new SecurityException("Unsigned or unexpected bundle signer");
                var cert = signers[0].getSignerCertPath().getCertificates().get(0);
                var hash = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(cert.getEncoded()));
                if (!hash.equalsIgnoreCase(args[1])) throw new SecurityException("Unexpected upload certificate");
                payloadCount++;
            }
            if (payloadCount == 0 || !seen.contains("BundleConfig.pb") || !seen.contains("base/manifest/AndroidManifest.xml")) {
                throw new SecurityException("Not an Android App Bundle");
            }
        }
        System.out.println("Verified signed bundle payload entries: " + payloadCount);
    }
}
