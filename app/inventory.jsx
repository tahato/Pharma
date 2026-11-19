import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import BarcodeScanner from "@/components/BarcodeScanner";
import Badge from "@/components/Badge";
import Button from "@/components/Button";
import Card from "@/components/Card";
import CountSheet from "@/components/CountSheet";
import EmptyState from "@/components/EmptyState";
import ErrorState from "@/components/ErrorState";
import KeyboardScrollView from "@/components/KeyboardScrollView";
import LoadingState from "@/components/LoadingState";
import ScreenHeader from "@/components/ScreenHeader";
import SearchBar from "@/components/SearchBar";
import { colors, font, hairline, spacing } from "@/constants/theme";
import { useAuth } from "@/lib/auth";
import useDebounce from "@/lib/useDebounce";
import { errorText } from "@/services/errors";
import { invalidateStock } from "@/services/invalidate";
import {
  applyCount,
  cancelCount,
  fetchCountHistory,
  fetchOpenCount,
  startCount,
} from "@/services/inventory";
import { resolveScan, searchProducts } from "@/services/products";
import { formatExpiry } from "@/tools/stock";

// Inventory count: count the batches on the shelf, review the differences, and
// (owner) apply them. Nothing changes in stock until the count is applied.
export default function Inventory() {
  const { t, i18n } = useTranslation();
  const { isOwner } = useAuth();
  const queryClient = useQueryClient();
  const insets = useSafeAreaInsets();
  const [query, setQuery] = useState("");
  const [scanning, setScanning] = useState(false);
  const [productId, setProductId] = useState(null); // product being counted

  const open = useQuery({ queryKey: ["inventory", "open"], queryFn: fetchOpenCount });
  const history = useQuery({
    queryKey: ["inventory", "history"],
    queryFn: () => fetchCountHistory(),
  });

  const debounced = useDebounce(query.trim());
  const search = useQuery({
    queryKey: ["productSearch", "count", debounced],
    queryFn: () => searchProducts(debounced),
    enabled: debounced.length > 0 && !!open.data,
  });
  const results = debounced ? (search.data ?? []) : [];

  const refreshAll = () => queryClient.invalidateQueries({ queryKey: ["inventory"] });
  const fail = (e) => Alert.alert(t("loadError"), errorText(t, e));

  const start = useMutation({ mutationFn: startCount, onSuccess: refreshAll, onError: fail });
  const cancel = useMutation({ mutationFn: cancelCount, onSuccess: refreshAll, onError: fail });
  const apply = useMutation({
    mutationFn: applyCount,
    onSuccess: (corrected) => {
      refreshAll();
      invalidateStock(queryClient);
      Alert.alert(t("countApplied"), t("countCorrected", { count: corrected }));
    },
    onError: fail,
  });

  const count = open.data;
  const lines = count?.lines ?? [];
  const differences = lines.filter((l) => l.difference !== 0);

  const handleScan = async (code) => {
    setScanning(false);
    try {
      const found = await resolveScan(code);
      if (found) {
        setQuery("");
        setProductId(found.product.id);
      } else {
        Alert.alert(t("productNotFound"), code);
      }
    } catch (e) {
      fail(e);
    }
  };

  const confirmApply = () =>
    Alert.alert(t("applyCountAsk"), t("applyCountBody", { count: differences.length }), [
      { text: t("cancel"), style: "cancel" },
      { text: t("applyCount"), onPress: () => apply.mutate(count.id) },
    ]);

  const confirmCancel = () =>
    Alert.alert(t("cancelCountAsk"), t("cancelCountBody"), [
      { text: t("cancel"), style: "cancel" },
      { text: t("cancelCount"), style: "destructive", onPress: () => cancel.mutate(count.id) },
    ]);

  const when = (iso) =>
    new Date(iso).toLocaleString(i18n.language, { dateStyle: "short", timeStyle: "short" });

  return (
    <View style={styles.screen}>
      <ScreenHeader title={t("inventory")} onBack={() => router.back()} />
      {open.isPending && <LoadingState />}
      {open.isError && <ErrorState error={open.error} onRetry={open.refetch} />}

      {open.isSuccess && !count && (
        <KeyboardScrollView
          contentContainerStyle={[styles.content, { paddingBottom: spacing.lg + insets.bottom }]}
        >
          <Card style={{ gap: spacing.sm }}>
            <Text style={styles.name}>{t("inventoryIntroTitle")}</Text>
            <Text style={styles.muted}>{t("inventoryIntro")}</Text>
          </Card>
          <Button title={t("startCount")} onPress={() => start.mutate()} loading={start.isPending} />

          <Text style={styles.section}>{t("pastCounts")}</Text>
          {history.data?.length === 0 && <Text style={styles.muted}>{t("noCounts")}</Text>}
          {history.data?.map((c) => (
            <Card key={c.id} style={styles.line}>
              <View style={{ flex: 1 }}>
                <Text style={styles.name}>{when(c.created_at)}</Text>
                <Text style={styles.muted}>
                  {t("countLines", { count: c.lineCount })} ·{" "}
                  {t("countDifferences", { count: c.differenceCount })}
                  {c.seller_name ? ` · ${c.seller_name}` : ""}
                </Text>
              </View>
              <Badge
                label={t(c.status === "applied" ? "countStatusApplied" : "countStatusCancelled")}
                tone={c.status === "applied" ? "success" : "warning"}
              />
            </Card>
          ))}
        </KeyboardScrollView>
      )}

      {count && (
        <>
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
            {results.map((p) => (
              <Pressable
                key={p.id}
                style={styles.result}
                onPress={() => {
                  setQuery("");
                  setProductId(p.id);
                }}
              >
                <Text style={styles.name}>{p.name}</Text>
              </Pressable>
            ))}

            <Text style={styles.muted}>
              {t("countLines", { count: lines.length })} ·{" "}
              {t("countDifferences", { count: differences.length })}
            </Text>
            {lines.length === 0 && (
              <EmptyState
                icon="clipboard-list-outline"
                title={t("noCountLines")}
                body={t("noCountLinesBody")}
              />
            )}
            {lines.map((l) => (
              <Card key={l.id} style={styles.line} onPress={() => setProductId(l.product_id)}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.name}>{l.product_name}</Text>
                  <Text style={styles.muted}>
                    {l.code} · {formatExpiry(l.expiry_date)}
                  </Text>
                  <Text style={styles.muted}>
                    {t("expectedQty", { count: l.expected_qty })} → {t("countedQty")} {l.counted_qty}
                  </Text>
                </View>
                {l.difference !== 0 ? (
                  <Badge
                    label={l.difference > 0 ? `+${l.difference}` : String(l.difference)}
                    tone={l.difference > 0 ? "success" : "danger"}
                  />
                ) : (
                  <Badge label="0" />
                )}
              </Card>
            ))}
          </KeyboardScrollView>

          <View style={[styles.bottom, { paddingBottom: spacing.md + insets.bottom }]}>
            {isOwner ? (
              <Button
                title={t("applyCount")}
                onPress={confirmApply}
                loading={apply.isPending}
              />
            ) : (
              <Text style={styles.muted}>{t("ownerApplies")}</Text>
            )}
            <Button
              title={t("cancelCount")}
              variant="secondary"
              onPress={confirmCancel}
              loading={cancel.isPending}
            />
          </View>
          <CountSheet
            visible={productId !== null}
            countId={count.id}
            productId={productId}
            lines={lines}
            onClose={() => setProductId(null)}
          />
          <BarcodeScanner
            visible={scanning}
            onClose={() => setScanning(false)}
            onScanned={handleScan}
          />
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg, gap: spacing.sm },
  section: { fontSize: font.small, color: colors.textSecondary, marginTop: spacing.md },
  result: {
    padding: spacing.md,
    backgroundColor: colors.primaryTint,
    borderRadius: 10,
  },
  line: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  name: { fontSize: font.body, fontWeight: "500", color: colors.text },
  muted: { fontSize: font.small, color: colors.textSecondary },
  bottom: {
    backgroundColor: colors.surface,
    borderTopColor: colors.border,
    borderTopWidth: hairline,
    padding: spacing.md,
    gap: spacing.sm,
  },
});
