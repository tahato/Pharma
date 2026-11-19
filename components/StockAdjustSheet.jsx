import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import BarcodeScanner from "@/components/BarcodeScanner";
import Button from "@/components/Button";
import Chip from "@/components/Chip";
import KeyboardScrollView from "@/components/KeyboardScrollView";
import MonthYearPicker from "@/components/MonthYearPicker";
import TextField from "@/components/TextField";
import { colors, font, radius, spacing } from "@/constants/theme";
import { errorText } from "@/services/errors";
import { invalidateStock } from "@/services/invalidate";
import { adjustStock } from "@/services/products";
import { fetchSuppliers } from "@/services/suppliers";
import { normalizeCode } from "@/tools/batch";
import { formatExpiry, formatPriceInput, parseDecimal } from "@/tools/stock";

// mode: "add" (new batch, needs an expiry; offers to print its label) or
// "remove" (from a chosen batch, or earliest expiry first).
// batches: the product's batches that still hold stock (id, code, quantity, expiry_date).
export default function StockAdjustSheet({ visible, mode, product, batches = [], onClose }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const insets = useSafeAreaInsets();
  const [qty, setQty] = useState("");
  const [expiry, setExpiry] = useState(null);
  const [lotNumber, setLotNumber] = useState("");
  const [cost, setCost] = useState("");
  const [supplierId, setSupplierId] = useState(null);
  const [reason, setReason] = useState("adjustment");
  const [batchId, setBatchId] = useState(null); // null = earliest expiry first
  const [codeText, setCodeText] = useState("");
  const [error, setError] = useState(null);
  const priceHt = product?.price_ht;
  const [pickingDate, setPickingDate] = useState(false);
  const [scanning, setScanning] = useState(false);

  useEffect(() => {
    if (visible) {
      setQty("");
      setExpiry(null);
      setLotNumber("");
      setCost(Number(priceHt) > 0 ? formatPriceInput(priceHt) : "");
      setSupplierId(null);
      setReason("adjustment");
      setBatchId(null);
      setCodeText("");
      setError(null);
    }
  }, [visible, priceHt]);

  const suppliers = useQuery({
    queryKey: ["suppliers"],
    queryFn: fetchSuppliers,
    enabled: visible && mode === "add",
  });

  const mutation = useMutation({
    mutationFn: adjustStock,
    onSuccess: (result, vars) => {
      invalidateStock(queryClient);
      onClose();
      if (mode === "add" && result?.batch_id) {
        Alert.alert(t("printLabelsAsk"), result.code, [
          { text: t("notNow"), style: "cancel" },
          {
            text: t("print"),
            onPress: () =>
              router.push({
                pathname: "/labels",
                params: { batch: result.batch_id, copies: String(vars.delta) },
              }),
          },
        ]);
      }
    },
    onError: (e) => setError(errorText(t, e)),
  });

  // Typing or scanning a lot code selects that batch of this product.
  const selectByCode = (text) => {
    setCodeText(text);
    const code = normalizeCode(text);
    const match = code ? batches.find((b) => b.code === code) : null;
    setBatchId(match ? match.id : null);
  };

  const submit = () => {
    const n = Number(qty);
    if (!Number.isInteger(n) || n <= 0) return setError(t("errNumber"));
    if (mode === "add" && !expiry) return setError(t("errExpiryRequired"));
    const unitCost = cost.trim() === "" ? null : parseDecimal(cost);
    if (mode === "add" && unitCost !== null && (Number.isNaN(unitCost) || unitCost < 0)) {
      return setError(t("errAmount"));
    }
    if (mode === "remove") {
      if (codeText.trim() && !batchId) return setError(t("errBatchNotFound"));
      const chosen = batches.find((b) => b.id === batchId);
      if (chosen && n > chosen.quantity) return setError(t("errBatchInsufficient"));
    }
    setError(null);
    mutation.mutate({
      productId: product.id,
      delta: mode === "add" ? n : -n,
      reason: mode === "add" ? "purchase" : reason,
      expiry: mode === "add" ? expiry : null,
      lotNumber: mode === "add" ? lotNumber : null,
      unitCost: mode === "add" ? unitCost : null,
      supplierId: mode === "add" ? supplierId : null,
      batchId: mode === "remove" ? batchId : null,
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
            <Text style={styles.title}>
              {t(mode === "add" ? "addStockTitle" : "removeStockTitle")}
            </Text>
            <Text style={styles.product}>{product?.name}</Text>

            <TextField
              label={t("quantity")}
              value={qty}
              onChangeText={setQty}
              keyboardType="numeric"
            />
            {mode === "add" ? (
              <>
                <TextField
                  label={t("expiryDate")}
                  icon="calendar-month-outline"
                  placeholder={t("expiryPlaceholder")}
                  value={expiry ? formatExpiry(expiry) : ""}
                  onPress={() => setPickingDate(true)}
                />
                <TextField
                  label={t("lotNumber")}
                  value={lotNumber}
                  onChangeText={setLotNumber}
                  autoCapitalize="characters"
                  autoCorrect={false}
                />
                <TextField
                  label={t("unitCost")}
                  value={cost}
                  onChangeText={setCost}
                  keyboardType="decimal-pad"
                />
                {(suppliers.data?.length ?? 0) > 0 && (
                  <>
                    <Text style={styles.sectionLabel}>{t("supplier")}</Text>
                    <View style={styles.chips}>
                      <Chip
                        label={t("noSupplier")}
                        selected={supplierId === null}
                        onPress={() => setSupplierId(null)}
                      />
                      {suppliers.data.map((sp) => (
                        <Chip
                          key={sp.id}
                          label={sp.name}
                          selected={supplierId === sp.id}
                          onPress={() => setSupplierId(sp.id)}
                        />
                      ))}
                    </View>
                  </>
                )}
              </>
            ) : (
              <>
                <View style={styles.chips}>
                  <Chip
                    label={t("reasonAdjustment")}
                    selected={reason === "adjustment"}
                    onPress={() => setReason("adjustment")}
                  />
                  <Chip
                    label={t("reasonExpired")}
                    selected={reason === "expired"}
                    onPress={() => setReason("expired")}
                  />
                </View>

                {batches.length > 0 && (
                  <>
                    <Text style={styles.sectionLabel}>{t("chooseBatch")}</Text>
                    <View style={styles.chips}>
                      <Chip
                        label={t("batchAuto")}
                        selected={batchId === null}
                        onPress={() => {
                          setBatchId(null);
                          setCodeText("");
                        }}
                      />
                      {batches.map((b) => (
                        <Chip
                          key={b.id}
                          label={`${b.code} · ${b.quantity} · ${formatExpiry(b.expiry_date)}`}
                          selected={batchId === b.id}
                          onPress={() => {
                            setBatchId(b.id);
                            setCodeText(b.code);
                          }}
                        />
                      ))}
                    </View>
                    <TextField
                      label={t("lotCode")}
                      placeholder={t("lotCodePlaceholder")}
                      value={codeText}
                      onChangeText={selectByCode}
                      icon="barcode-scan"
                      onIconPress={() => setScanning(true)}
                      autoCapitalize="characters"
                      autoCorrect={false}
                    />
                  </>
                )}
              </>
            )}

            {error ? <Text style={styles.error}>{error}</Text> : null}
            <Button
              title={t("confirm")}
              onPress={submit}
              loading={mutation.isPending}
            />
            <Button title={t("cancel")} variant="secondary" onPress={onClose} />
          </KeyboardScrollView>
        </View>
      </View>
      <MonthYearPicker
        visible={pickingDate}
        value={expiry}
        onChange={setExpiry}
        onClose={() => setPickingDate(false)}
      />
      <BarcodeScanner
        visible={scanning}
        onClose={() => setScanning(false)}
        onScanned={(code) => {
          setScanning(false);
          selectByCode(code);
        }}
      />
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
    maxHeight: "85%",
    paddingTop: spacing.md,
  },
  handle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.inputBorder,
    alignSelf: "center",
  },
  content: { padding: spacing.lg, paddingBottom: spacing.xl, gap: spacing.md },
  title: { fontSize: font.title, fontWeight: "500", color: colors.text },
  product: { fontSize: font.body, color: colors.textSecondary, marginTop: -spacing.sm },
  sectionLabel: { fontSize: font.small, color: colors.textSecondary },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  error: { color: colors.danger, fontSize: font.small },
});
