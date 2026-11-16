import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Badge from "@/components/Badge";
import Button from "@/components/Button";
import Card from "@/components/Card";
import Chip from "@/components/Chip";
import ErrorState from "@/components/ErrorState";
import KeyboardScrollView from "@/components/KeyboardScrollView";
import LoadingState from "@/components/LoadingState";
import ScreenHeader from "@/components/ScreenHeader";
import TextField from "@/components/TextField";
import { colors, font, hairline, spacing } from "@/constants/theme";
import { useAuth } from "@/lib/auth";
import { closeDay, fetchDayReport } from "@/services/closing";
import { errorText } from "@/services/errors";
import { formatDA, localDateString, parseDecimal } from "@/tools/stock";

const dayOffset = (days) => {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return localDateString(d);
};

function Line({ label, value, strong, last }) {
  return (
    <View style={[styles.line, last && { borderBottomWidth: 0 }]}>
      <Text style={strong ? styles.strong : styles.label}>{label}</Text>
      <Text style={strong ? styles.strong : styles.value}>{value}</Text>
    </View>
  );
}

// The till of a day: sales and refunds by payment method, the cash expected, and
// (owner) the closing with the cash really counted.
export default function Closing() {
  const { t, i18n } = useTranslation();
  const { isOwner } = useAuth();
  const queryClient = useQueryClient();
  const insets = useSafeAreaInsets();
  const [which, setWhich] = useState(0); // 0 = today, 1 = yesterday
  const [counted, setCounted] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState(null);
  const day = dayOffset(which);

  const { data, isPending, isError, error: loadError, refetch } = useQuery({
    queryKey: ["closing", day],
    queryFn: () => fetchDayReport(day),
  });

  const close = useMutation({
    mutationFn: closeDay,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["closing"] });
      setCounted("");
      setNote("");
    },
    onError: (e) => setError(errorText(t, e)),
  });

  const submit = () => {
    const amount = parseDecimal(counted);
    if (Number.isNaN(amount) || amount < 0) return setError(t("errAmount"));
    setError(null);
    Alert.alert(t("closeDayAsk"), t("closeDayWarn"), [
      { text: t("cancel"), style: "cancel" },
      {
        text: t("closeDay"),
        onPress: () => close.mutate({ day, countedCash: amount, note }),
      },
    ]);
  };

  const closing = data?.closing;
  const diff = closing ? closing.countedCash - closing.expectedCash : 0;

  return (
    <View style={styles.screen}>
      <ScreenHeader title={t("dayClosing")} onBack={() => router.back()} />
      <KeyboardScrollView
        contentContainerStyle={[styles.content, { paddingBottom: spacing.lg + insets.bottom }]}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.chips}>
          <Chip label={t("periodToday")} selected={which === 0} onPress={() => setWhich(0)} />
          <Chip label={t("yesterday")} selected={which === 1} onPress={() => setWhich(1)} />
        </View>

        {isPending && <LoadingState />}
        {isError && <ErrorState error={loadError} onRetry={refetch} />}
        {data && (
          <>
            <Card>
              <Line label={t("salesCount", { count: data.salesCount })} value="" />
              <Line label={t("cashSales")} value={formatDA(data.cashSales)} />
              <Line label={t("cardSales")} value={formatDA(data.cardSales)} />
              <Line label={t("cashRefunds")} value={`- ${formatDA(data.cashRefunds)}`} />
              <Line label={t("cardRefunds")} value={`- ${formatDA(data.cardRefunds)}`} />
              <Line label={t("expectedCash")} value={formatDA(data.expectedCash)} strong last />
            </Card>

            {closing ? (
              <Card>
                <View style={styles.closedHead}>
                  <Badge label={t("dayClosed")} tone="success" />
                  <Text style={styles.muted}>
                    {t("closedBy", {
                      name: closing.closedBy ?? "",
                      date: new Date(closing.closedAt).toLocaleString(i18n.language, {
                        dateStyle: "short",
                        timeStyle: "short",
                      }),
                    })}
                  </Text>
                </View>
                <Line label={t("countedCash")} value={formatDA(closing.countedCash)} />
                <Line
                  label={t("cashDifference")}
                  value={
                    Math.abs(diff) < 0.005
                      ? t("noDifference")
                      : `${diff > 0 ? "+" : "-"} ${formatDA(Math.abs(diff))}`
                  }
                  strong
                  last={!closing.note}
                />
                {closing.note ? <Text style={styles.muted}>{closing.note}</Text> : null}
              </Card>
            ) : isOwner ? (
              <>
                <TextField
                  label={t("countedCash")}
                  value={counted}
                  onChangeText={setCounted}
                  keyboardType="decimal-pad"
                />
                <TextField label={t("closingNote")} value={note} onChangeText={setNote} />
                {error ? <Text style={styles.error}>{error}</Text> : null}
                <Button title={t("closeDay")} onPress={submit} loading={close.isPending} />
              </>
            ) : (
              <Text style={styles.muted}>{t("closingOwnerOnly")}</Text>
            )}
          </>
        )}
      </KeyboardScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg, gap: spacing.md },
  chips: { flexDirection: "row", gap: spacing.sm },
  line: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: spacing.md,
    borderBottomColor: colors.border,
    borderBottomWidth: hairline,
  },
  label: { fontSize: font.body, color: colors.text, flex: 1 },
  value: { fontSize: font.body, color: colors.textSecondary },
  strong: { fontSize: font.title, fontWeight: "500", color: colors.text },
  closedHead: { gap: spacing.xs, paddingVertical: spacing.sm },
  muted: { fontSize: font.small, color: colors.textSecondary },
  error: { color: colors.danger, fontSize: font.small },
});
