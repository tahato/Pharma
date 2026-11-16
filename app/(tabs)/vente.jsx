import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  Alert,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import ReanimatedSwipeable from "react-native-gesture-handler/ReanimatedSwipeable";
import BarcodeScanner from "@/components/BarcodeScanner";
import Button from "@/components/Button";
import Card from "@/components/Card";
import Chip from "@/components/Chip";
import EmptyState from "@/components/EmptyState";
import KeyboardScrollView from "@/components/KeyboardScrollView";
import ScreenHeader from "@/components/ScreenHeader";
import SearchBar from "@/components/SearchBar";
import Stepper from "@/components/Stepper";
import { colors, font, hairline, radius, spacing } from "@/constants/theme";
import useDebounce from "@/lib/useDebounce";
import { errorText } from "@/services/errors";
import { invalidateSales } from "@/services/invalidate";
import { resolveScan, searchProducts } from "@/services/products";
import { printReceipt } from "@/services/receipt";
import { createSale } from "@/services/sales";
import { isLotCode } from "@/tools/batch";
import { formatDA, formatExpiry } from "@/tools/stock";

// A cart line is a product, optionally tied to one batch (scanned or typed lot code).
const lineKey = (l) => `${l.product.id}:${l.batch?.id ?? ""}`;
const stockOf = (l) => (l.batch ? l.batch.quantity : l.product.qty);

export default function Vente() {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const insets = useSafeAreaInsets();
  const [payment, setPayment] = useState("cash"); // "cash" | "card"
  const [query, setQuery] = useState("");
  const [cart, setCart] = useState([]); // [{ product, batch|null, qty }]
  const [confirming, setConfirming] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [saleError, setSaleError] = useState(null);
  // One id per cart content: retrying the same sale after a network error can
  // never record it twice. Any change to the cart starts a new id.
  const saleId = useRef(null);

  const debounced = useDebounce(query.trim());
  const search = useQuery({
    queryKey: ["productSearch", debounced],
    queryFn: () => searchProducts(debounced),
    enabled: debounced.length > 0,
  });
  const results = debounced ? (search.data ?? []) : [];

  // A typed lot code finds its batch directly.
  const lotQuery = useQuery({
    queryKey: ["productSearch", "lot", debounced.toUpperCase()],
    queryFn: () => resolveScan(debounced),
    enabled: isLotCode(debounced),
  });
  const lotHit = isLotCode(debounced) ? lotQuery.data : null;

  const updateCart = (next) => {
    saleId.current = null;
    setCart(next);
  };

  const addToCart = (product, batch = null) => {
    if (batch) {
      if (batch.is_expired) {
        Alert.alert(product.name, t("errBatchExpired"));
        return;
      }
      if (batch.quantity <= 0) {
        Alert.alert(product.name, t("batchEmpty"));
        return;
      }
    } else if (product.qty <= 0) {
      Alert.alert(product.name, t("outOfStock"));
      return;
    }
    const line = { product, batch, qty: 1 };
    const key = lineKey(line);
    const existing = cart.find((l) => lineKey(l) === key);
    updateCart(
      existing
        ? cart.map((l) =>
            lineKey(l) === key ? { ...l, qty: Math.min(l.qty + 1, stockOf(l)) } : l,
          )
        : [...cart, line],
    );
    setQuery("");
  };

  // A scanned or typed code: a lot code picks that batch, a product barcode
  // leaves the batch to the earliest-expiry rule.
  const handleScan = async (code) => {
    setScanning(false);
    try {
      const found = await resolveScan(code);
      if (found) addToCart(found.product, found.batch);
      else Alert.alert(t("productNotFound"), code);
    } catch (e) {
      Alert.alert(t("loadError"), errorText(t, e));
    }
  };

  // Soft warning only: an earlier-expiring batch of the same product still has stock.
  const earlierBatchDate = (line) =>
    line.batch &&
    line.product.next_expiry &&
    line.batch.expiry_date > line.product.next_expiry
      ? line.product.next_expiry
      : null;

  // Setting the quantity to 0 removes the line.
  const setQty = (key, qty) =>
    updateCart(
      qty <= 0
        ? cart.filter((l) => lineKey(l) !== key)
        : cart.map((l) => (lineKey(l) === key ? { ...l, qty } : l)),
    );

  const count = cart.reduce((sum, l) => sum + l.qty, 0);
  const total = cart.reduce((sum, l) => sum + l.qty * Number(l.product.price_ppa), 0);

  const sale = useMutation({
    mutationFn: () => {
      saleId.current ??= randomUUID();
      return createSale(
        cart.map((l) => ({ productId: l.product.id, batchId: l.batch?.id, qty: l.qty })),
        saleId.current,
        payment,
      );
    },
    onSuccess: (id) => {
      invalidateSales(queryClient);
      saleId.current = null;
      setCart([]);
      setConfirming(false);
      setPayment("cash");
      Alert.alert(t("saleSaved"), formatDA(total), [
        { text: t("notNow"), style: "cancel" },
        {
          text: t("printReceipt"),
          onPress: () =>
            printReceipt(id, t, i18n.language).catch(() =>
              Alert.alert(t("printError")),
            ),
        },
      ]);
    },
    onError: (e) => {
      setSaleError(errorText(t, e));
      // Stock may have changed since the products were loaded.
      invalidateSales(queryClient);
    },
  });

  const openConfirm = () => {
    setSaleError(null);
    setConfirming(true);
  };

  return (
    <View style={styles.screen}>
      <ScreenHeader title={t("sales")} />
      <KeyboardScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        <SearchBar
          value={query}
          onChangeText={setQuery}
          placeholder={t("addProductSearch")}
          onScan={() => setScanning(true)}
        />
        {lotHit?.batch && (
          <Pressable
            style={styles.result}
            onPress={() => addToCart(lotHit.product, lotHit.batch)}
          >
            <View style={{ flex: 1 }}>
              <Text style={styles.name}>{lotHit.product.name}</Text>
              <Text style={styles.price}>
                {t("batchCode", { code: lotHit.batch.code })} ·{" "}
                {t("expiresOn", { date: formatExpiry(lotHit.batch.expiry_date) })}
              </Text>
            </View>
            <Text style={styles.price}>{formatDA(lotHit.product.price_ppa)}</Text>
          </Pressable>
        )}
        {results.map((p) => (
          <Pressable key={p.id} style={styles.result} onPress={() => addToCart(p)}>
            <Text style={styles.name}>{p.name}</Text>
            <Text style={styles.price}>{formatDA(p.price_ppa)}</Text>
          </Pressable>
        ))}

        {cart.length === 0 && (
          <EmptyState
            icon="cart-outline"
            title={t("emptyCart")}
            body={t("emptyCartBody")}
          />
        )}

        {cart.map((line) => (
          <ReanimatedSwipeable
            key={lineKey(line)}
            overshootRight={false}
            renderRightActions={() => (
              <Pressable
                style={styles.remove}
                onPress={() => setQty(lineKey(line), 0)}
              >
                <MaterialCommunityIcons name="trash-can-outline" size={20} color={colors.onPrimary} />
                <Text style={styles.removeText}>{t("delete")}</Text>
              </Pressable>
            )}
          >
            <Card style={styles.line}>
              <View style={{ flex: 1 }}>
                <Text style={styles.name}>{line.product.name}</Text>
                <Text style={styles.price}>{formatDA(line.product.price_ppa)}</Text>
                {line.batch && (
                  <Text style={styles.price}>
                    {t("batchCode", { code: line.batch.code })} ·{" "}
                    {t("expiresOn", { date: formatExpiry(line.batch.expiry_date) })}
                  </Text>
                )}
                {earlierBatchDate(line) && (
                  <Text style={styles.warning}>
                    {t("earlierBatch", { date: formatExpiry(earlierBatchDate(line)) })}
                  </Text>
                )}
              </View>
              <Stepper
                value={line.qty}
                onChange={(v) => setQty(lineKey(line), Math.min(v, stockOf(line)))}
              />
            </Card>
          </ReanimatedSwipeable>
        ))}
      </KeyboardScrollView>

      {cart.length > 0 && (
        <View style={styles.bottom}>
          <View style={styles.totalRow}>
            <Text style={styles.price}>{t("items", { count })}</Text>
            <Text style={styles.total}>{formatDA(total)}</Text>
          </View>
          <Button title={t("checkout")} onPress={openConfirm} />
        </View>
      )}

      <BarcodeScanner
        visible={scanning}
        onClose={() => setScanning(false)}
        onScanned={handleScan}
      />

      <Modal
        transparent
        visible={confirming}
        animationType="slide"
        statusBarTranslucent
        navigationBarTranslucent
        onRequestClose={() => setConfirming(false)}
      >
        <Pressable style={styles.backdrop} onPress={() => setConfirming(false)} />
        <View style={[styles.sheet, { paddingBottom: spacing.xl + insets.bottom }]}>
          <View style={styles.handle} />
          <Text style={styles.sheetTitle}>{t("confirmSale")}</Text>
          {cart.map((l) => (
            <View key={lineKey(l)} style={styles.sheetRow}>
              <Text style={styles.name}>
                {l.product.name} x{l.qty}
                {l.batch ? ` · ${l.batch.code}` : ""}
              </Text>
              <Text style={styles.name}>{formatDA(l.qty * Number(l.product.price_ppa))}</Text>
            </View>
          ))}
          <View style={styles.sheetRow}>
            <Text style={styles.sheetTotal}>{t("total")}</Text>
            <Text style={styles.sheetTotal}>{formatDA(total)}</Text>
          </View>
          <View style={styles.payRow}>
            <Text style={styles.price}>{t("paymentMethod")}</Text>
            <View style={styles.payChips}>
              <Chip
                label={t("payCash")}
                selected={payment === "cash"}
                onPress={() => setPayment("cash")}
              />
              <Chip
                label={t("payCard")}
                selected={payment === "card"}
                onPress={() => setPayment("card")}
              />
            </View>
          </View>
          {saleError ? <Text style={styles.error}>{saleError}</Text> : null}
          <Button
            title={t("confirm")}
            loading={sale.isPending}
            onPress={() => {
              setSaleError(null);
              sale.mutate();
            }}
          />
          <Button
            title={t("cancel")}
            variant="secondary"
            onPress={() => setConfirming(false)}
          />
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg, gap: spacing.sm },
  result: {
    flexDirection: "row",
    justifyContent: "space-between",
    padding: spacing.md,
    backgroundColor: colors.primaryTint,
    borderRadius: radius.input,
  },
  line: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingVertical: spacing.md,
  },
  remove: {
    width: 80,
    marginLeft: spacing.sm,
    backgroundColor: colors.danger,
    borderRadius: radius.card,
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
  },
  removeText: { color: colors.onPrimary, fontSize: font.caption },
  name: { fontSize: font.body, fontWeight: "500", color: colors.text },
  price: { fontSize: font.small, color: colors.textSecondary },
  warning: { fontSize: font.small, color: colors.warning },
  bottom: {
    backgroundColor: colors.surface,
    borderTopColor: colors.border,
    borderTopWidth: hairline,
    padding: spacing.md,
    gap: spacing.sm,
  },
  payRow: { gap: spacing.sm },
  payChips: { flexDirection: "row", gap: spacing.sm },
  totalRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  total: { fontSize: 18, fontWeight: "500", color: colors.text },
  backdrop: { flex: 1, backgroundColor: colors.overlay },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    padding: spacing.lg,
    paddingBottom: spacing.xl,
    gap: spacing.sm,
  },
  handle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.inputBorder,
    alignSelf: "center",
    marginBottom: spacing.sm,
  },
  sheetTitle: { fontSize: font.title, fontWeight: "500", color: colors.text },
  sheetRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingVertical: spacing.xs,
  },
  sheetTotal: { fontSize: 14, fontWeight: "500", color: colors.text },
  error: { color: colors.danger, fontSize: font.small },
});
