import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, Text, View } from "react-native";
import BottomSheet from "@/components/BottomSheet";
import Badge from "@/components/Badge";
import Button from "@/components/Button";
import TextField from "@/components/TextField";
import { colors, font, spacing } from "@/constants/theme";
import { errorText } from "@/services/errors";
import { setCountLine } from "@/services/inventory";
import { fetchProduct } from "@/services/products";
import { formatExpiry } from "@/tools/stock";

// Count the batches of one product. lines: the lines already counted in this count.
// Leave a batch empty to skip it.
export default function CountSheet({ visible, countId, productId, lines, onClose }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [values, setValues] = useState({});
  const [error, setError] = useState(null);

  const product = useQuery({
    queryKey: ["product", productId],
    queryFn: () => fetchProduct(productId),
    enabled: visible && !!productId,
  });
  const batches = product.data?.batches ?? [];

  useEffect(() => {
    if (!visible) return;
    const v = {};
    for (const l of lines) {
      if (l.product_id === productId) v[l.batch_id] = String(l.counted_qty);
    }
    setValues(v);
    setError(null);
  }, [visible, productId, lines]);

  const save = useMutation({
    mutationFn: async (entries) => {
      for (const e of entries) await setCountLine({ countId, ...e });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["inventory"] });
      onClose();
    },
    onError: (e) => setError(errorText(t, e)),
  });

  const submit = () => {
    const entries = [];
    for (const b of batches) {
      const text = (values[b.id] ?? "").trim();
      if (text === "") continue;
      const n = Number(text);
      if (!Number.isInteger(n) || n < 0) return setError(t("errNumber"));
      entries.push({ batchId: b.id, counted: n });
    }
    if (entries.length === 0) return onClose();
    setError(null);
    save.mutate(entries);
  };

  return (
    <BottomSheet visible={visible} onClose={onClose}>
      <Text style={styles.title}>{t("countProduct")}</Text>
      <Text style={styles.product}>{product.data?.name ?? ""}</Text>
      {batches.map((b) => (
        <View key={b.id} style={styles.batch}>
          <View style={{ flex: 1 }}>
            <Text style={styles.code}>{b.code}</Text>
            <Text style={styles.muted}>
              {t("expectedQty", { count: b.quantity })} · {formatExpiry(b.expiry_date)}
            </Text>
            {new Date(`${b.expiry_date}T23:59:59`) < new Date() && (
              <Badge label={t("reasonExpired")} tone="danger" />
            )}
          </View>
          <TextField
            style={styles.input}
            placeholder={t("countedQty")}
            value={values[b.id] ?? ""}
            onChangeText={(v) => setValues((prev) => ({ ...prev, [b.id]: v }))}
            keyboardType="numeric"
          />
        </View>
      ))}
      {product.isSuccess && batches.length === 0 && (
        <Text style={styles.muted}>{t("noBatches")}</Text>
      )}
      {error ? <Text style={styles.error}>{error}</Text> : null}
      <Button title={t("save")} onPress={submit} loading={save.isPending} />
      <Button title={t("cancel")} variant="secondary" onPress={onClose} />
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: font.title, fontWeight: "500", color: colors.text },
  product: { fontSize: font.body, color: colors.textSecondary, marginTop: -spacing.sm },
  batch: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  input: { width: 110 },
  code: { fontSize: font.body, fontWeight: "500", color: colors.text },
  muted: { fontSize: font.small, color: colors.textSecondary },
  error: { color: colors.danger, fontSize: font.small },
});
