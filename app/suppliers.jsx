import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { FlatList, Pressable, StyleSheet, Text, View } from "react-native";
import Card from "@/components/Card";
import EmptyState from "@/components/EmptyState";
import ErrorState from "@/components/ErrorState";
import LoadingState from "@/components/LoadingState";
import ScreenHeader from "@/components/ScreenHeader";
import SupplierSheet from "@/components/SupplierSheet";
import { colors, font, spacing } from "@/constants/theme";
import { useAuth } from "@/lib/auth";
import { fetchSuppliers } from "@/services/suppliers";

// Owner only: the suppliers staff can pick when receiving stock.
export default function Suppliers() {
  const { t } = useTranslation();
  const { isOwner } = useAuth();
  const insets = useSafeAreaInsets();
  const [editing, setEditing] = useState(undefined); // undefined = closed, null = new
  const { data, isPending, isError, error, refetch, isRefetching } = useQuery({
    queryKey: ["suppliers"],
    queryFn: fetchSuppliers,
    enabled: isOwner,
  });

  return (
    <View style={styles.screen}>
      <ScreenHeader title={t("suppliers")} onBack={() => router.back()} />
      {!isOwner ? (
        <EmptyState icon="lock-outline" title={t("ownersOnly")} />
      ) : (
        <>
          <FlatList
            data={data ?? []}
            keyExtractor={(s) => s.id}
            contentContainerStyle={[styles.list, { paddingBottom: 96 + insets.bottom }]}
            ItemSeparatorComponent={() => <View style={{ height: spacing.sm }} />}
            refreshing={isRefetching}
            onRefresh={refetch}
            ListEmptyComponent={
              isPending ? (
                <LoadingState />
              ) : isError ? (
                <ErrorState error={error} onRetry={refetch} />
              ) : (
                <EmptyState icon="truck-outline" title={t("noSuppliers")} body={t("noSuppliersBody")} />
              )
            }
            renderItem={({ item }) => (
              <Card style={styles.row} onPress={() => setEditing(item)}>
                <MaterialCommunityIcons name="truck-outline" size={20} color={colors.primary} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.name}>{item.name}</Text>
                  {item.phone ? <Text style={styles.muted}>{item.phone}</Text> : null}
                </View>
              </Card>
            )}
          />
          <Pressable
            style={[styles.fab, { bottom: spacing.lg + insets.bottom }]}
            onPress={() => setEditing(null)}
          >
            <MaterialCommunityIcons name="plus" size={28} color={colors.onPrimary} />
          </Pressable>
          <SupplierSheet
            visible={editing !== undefined}
            supplier={editing ?? null}
            onClose={() => setEditing(undefined)}
          />
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  list: { padding: spacing.lg },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md, minHeight: 56 },
  name: { fontSize: font.body, fontWeight: "500", color: colors.text },
  muted: { fontSize: font.small, color: colors.textSecondary },
  fab: {
    position: "absolute",
    right: spacing.lg,
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
    elevation: 4,
  },
});
