import { useMutation, useQueryClient } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Modal, Pressable, StyleSheet, Switch, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Button from "@/components/Button";
import Chip from "@/components/Chip";
import KeyboardScrollView from "@/components/KeyboardScrollView";
import Stepper from "@/components/Stepper";
import TextField from "@/components/TextField";
import { colors, font, hairline, radius, spacing } from "@/constants/theme";
import { errorText } from "@/services/errors";
import { invalidateSales } from "@/services/invalidate";
import { returnSale } from "@/services/sales";
import { formatDA } from "@/tools/stock";

const REASONS = [
  { key: "cashier_error", label: "returnReasonCashier" },
  { key: "customer_return", label: "returnReasonCustomer" },
  { key: "damaged", label: "returnReasonDamaged" },
  { key: "other", label: "returnReasonOther" },
];

// Lines of the sale that can still be returned, one per product and price (a sale
// can span several batches of a product; the units are spread over them on submit).
function returnableGroups(sale) {
  const groups = [];
  for (const item of sale?.sale_items ?? []) {
    const returned = (item.sale_return_items ?? []).reduce((s, r) => s + r.quantity, 0);
    const remaining = item.quantity - returned;
    if (remaining <= 0) continue;
    const key = `${item.product_id}:${item.unit_price}`;
    let g = groups.find((x) => x.key === key);
    if (!g) {
      g = { key, name: item.products?.name ?? "", unitPrice: Number(item.unit_price), items: [], remaining: 0 };
      groups.push(g);
    }
    g.items.push({ id: item.id, remaining });
    g.remaining += remaining;
  }
  return groups;
}

// mode "cancel": every remaining unit is preselected. mode "return": pick the
// quantities. Both go through return_sale.
export default function ReturnSheet({ visible, mode, sale, onClose }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const insets = useSafeAreaInsets();
  const groups = useMemo(() => returnableGroups(sale), [sale]);
  const [qty, setQty] = useState({});
  const [restock, setRestock] = useState({});
  const [reason, setReason] = useState(null); // optional
  const [note, setNote] = useState("");
  const [error, setError] = useState(null);
  const returnId = useRef(null);

  useEffect(() => {
    if (!visible) return;
    const q = {};
    const r = {};
    for (const g of groups) {
      q[g.key] = mode === "cancel" ? g.remaining : 0;
      r[g.key] = true;
    }
    setQty(q);
    setRestock(r);
    setReason(null);
    setNote("");
    setError(null);
    returnId.current = null;
  }, [visible, mode, groups]);

  const mutation = useMutation({
    mutationFn: returnSale,
    onSuccess: () => {
      invalidateSales(queryClient);
      onClose();
    },
    onError: (e) => setError(errorText(t, e)),
  });

  const refund = groups.reduce((s, g) => s + (qty[g.key] ?? 0) * g.unitPrice, 0);

  // Tapping the chosen reason again clears it (the reason is optional).
  const chooseReason = (key) => {
    const next = reason === key ? null : key;
    setReason(next);
    // Damaged boxes do not go back on the shelf; every other choice does.
    setRestock(Object.fromEntries(groups.map((g) => [g.key, next !== "damaged"])));
  };

  const submit = () => {
    const items = [];
    for (const g of groups) {
      let left = qty[g.key] ?? 0;
      for (const it of g.items) {
        if (left <= 0) break;
        const take = Math.min(left, it.remaining);
        items.push({ saleItemId: it.id, quantity: take, restock: restock[g.key] ?? true });
        left -= take;
      }
    }
    if (items.length === 0) return setError(t("returnNothing"));
    setError(null);
    returnId.current ??= randomUUID();
    mutation.mutate({
      saleId: sale.id,
      items,
      reason,
      note,
      returnId: returnId.current,
    });
  };

  return (
    <Modal
      transparent
      visible={visible}
      animationType="slide"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}
    >
      <View style={styles.root}>
        <Pressable style={styles.backdrop} onPress={onClose} />
        <View style={styles.sheet}>
          <View style={styles.handle} />
          <KeyboardScrollView
            contentContainerStyle={[styles.content, { paddingBottom: spacing.xl + insets.bottom }]}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
          >
            <Text style={styles.title}>{t(mode === "cancel" ? "cancelTitle" : "returnTitle")}</Text>

            {groups.map((g) => (
              <View key={g.key} style={styles.line}>
                <View style={styles.lineTop}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.name}>{g.name}</Text>
                    <Text style={styles.muted}>
                      {formatDA(g.unitPrice)} · {t("returnRemaining", { count: g.remaining })}
                    </Text>
                  </View>
                  <Stepper
                    value={qty[g.key] ?? 0}
                    onChange={(v) =>
                      setQty((q) => ({ ...q, [g.key]: Math.max(0, Math.min(g.remaining, v)) }))
                    }
                  />
                </View>
                <View style={styles.restock}>
                  <Text style={styles.muted}>{t("restock")}</Text>
                  <Switch
                    value={restock[g.key] ?? true}
                    onValueChange={(v) => setRestock((r) => ({ ...r, [g.key]: v }))}
                    trackColor={{ true: colors.primary }}
                  />
                </View>
              </View>
            ))}

            <Text style={styles.sectionLabel}>{t("returnReasonOptional")}</Text>
            <View style={styles.chips}>
              {REASONS.map((r) => (
                <Chip
                  key={r.key}
                  label={t(r.label)}
                  selected={reason === r.key}
                  onPress={() => chooseReason(r.key)}
                />
              ))}
            </View>
            <TextField label={t("returnNote")} value={note} onChangeText={setNote} />

            <Text style={styles.refund}>{t("returnRefund", { amount: formatDA(refund) })}</Text>
            {error ? <Text style={styles.error}>{error}</Text> : null}
            <Button title={t("returnConfirm")} onPress={submit} loading={mutation.isPending} />
            <Button title={t("cancel")} variant="secondary" onPress={onClose} />
          </KeyboardScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: "flex-end" },
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: colors.overlay },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    maxHeight: "90%",
    paddingTop: spacing.md,
  },
  handle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.inputBorder,
    alignSelf: "center",
  },
  content: { padding: spacing.lg, gap: spacing.md },
  title: { fontSize: font.title, fontWeight: "500", color: colors.text },
  line: {
    gap: spacing.sm,
    paddingBottom: spacing.md,
    borderBottomColor: colors.border,
    borderBottomWidth: hairline,
  },
  lineTop: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  restock: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  name: { fontSize: font.body, fontWeight: "500", color: colors.text },
  muted: { fontSize: font.small, color: colors.textSecondary },
  sectionLabel: { fontSize: font.small, color: colors.textSecondary },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  refund: { fontSize: font.title, fontWeight: "500", color: colors.text },
  error: { color: colors.danger, fontSize: font.small },
});
