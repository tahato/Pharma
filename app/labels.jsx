import { useQuery } from "@tanstack/react-query";
import * as Print from "expo-print";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Button from "@/components/Button";
import Card from "@/components/Card";
import ErrorState from "@/components/ErrorState";
import LoadingState from "@/components/LoadingState";
import ScreenHeader from "@/components/ScreenHeader";
import Stepper from "@/components/Stepper";
import { colors, font, spacing } from "@/constants/theme";
import { fetchBatchById } from "@/services/products";
import { buildLabelsHtml } from "@/tools/labels";
import { formatDA, formatExpiry } from "@/tools/stock";

const MAX_COPIES = 500;

// Prints the labels of one batch: name, expiry, price and a Code 128 barcode of
// the batch code. Opened with ?batch=<id>&copies=<n> (n = boxes received).
export default function Labels() {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { batch: batchId, copies: copiesParam } = useLocalSearchParams();
  const initial = Math.min(Math.max(parseInt(String(copiesParam ?? "1"), 10) || 1, 1), MAX_COPIES);
  const [copies, setCopies] = useState(initial);
  const [printing, setPrinting] = useState(false);
  const [error, setError] = useState(null);

  const { data: batch, isPending, isError, error: loadError, refetch } = useQuery({
    queryKey: ["batch", batchId],
    queryFn: () => fetchBatchById(batchId),
  });

  const print = async () => {
    setPrinting(true);
    setError(null);
    try {
      await Print.printAsync({ html: buildLabelsHtml(batch, copies) });
    } catch {
      setError(t("printError"));
    } finally {
      setPrinting(false);
    }
  };

  return (
    <View style={styles.screen}>
      <ScreenHeader title={t("labelsTitle")} onBack={() => router.back()} />
      {isPending && <LoadingState />}
      {isError && <ErrorState error={loadError} onRetry={refetch} />}
      {batch && (
        <ScrollView
          contentContainerStyle={[styles.content, { paddingBottom: spacing.lg + insets.bottom }]}
        >
          <Card style={styles.preview}>
            <Text style={styles.name}>{batch.name}</Text>
            <Text style={styles.muted}>
              {t("expiresOn", { date: formatExpiry(batch.expiry_date) })}
              {batch.lot_number ? ` · ${t("lotNumberShort", { number: batch.lot_number })}` : ""}
              {` · ${formatDA(batch.price_ppa)}`}
            </Text>
            <Text style={styles.code}>{batch.code}</Text>
          </Card>

          <View style={styles.row}>
            <Text style={styles.label}>{t("copies")}</Text>
            <Stepper
              value={copies}
              onChange={(v) => setCopies(Math.min(Math.max(v, 1), MAX_COPIES))}
            />
          </View>
          <Text style={styles.muted}>{t("labelHint")}</Text>

          {error ? <Text style={styles.error}>{error}</Text> : null}
          <Button title={t("print")} onPress={print} loading={printing} />
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg, gap: spacing.md },
  preview: { gap: spacing.xs, alignItems: "center", paddingVertical: spacing.lg },
  name: { fontSize: font.title, fontWeight: "500", color: colors.text, textAlign: "center" },
  muted: { fontSize: font.small, color: colors.textSecondary },
  code: { fontSize: 20, fontWeight: "500", color: colors.text, letterSpacing: 2, marginTop: spacing.sm },
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  label: { fontSize: font.body, color: colors.text },
  error: { color: colors.danger, fontSize: font.small },
});
