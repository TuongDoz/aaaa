package vn.ptqd.drs;

import java.util.List;
import java.util.Map;

record ImportOptions(
    Boolean decodeTcvn3,
    Boolean inheritParentChild,
    Boolean splitCoOwnersPlus,
    String publicLandPolicy,
    Boolean groupMultiParcelOwners,
    Boolean excludeProjectPortfolio,
    List<SheetConfig> sheets
) {
    static ImportOptions defaults() {
        return new ImportOptions(null, Boolean.TRUE, Boolean.FALSE, "KEEP", Boolean.TRUE, Boolean.TRUE, List.of());
    }

    boolean inheritEnabled() {
        return inheritParentChild == null || inheritParentChild;
    }

    boolean splitCoOwnersEnabled() {
        return Boolean.TRUE.equals(splitCoOwnersPlus);
    }

    String effectivePublicLandPolicy() {
        return "SKIP".equalsIgnoreCase(publicLandPolicy) ? "SKIP" : "KEEP";
    }

    boolean groupOwnersEnabled() {
        return groupMultiParcelOwners == null || groupMultiParcelOwners;
    }

    boolean excludePortfolioEnabled() {
        return excludeProjectPortfolio == null || excludeProjectPortfolio;
    }

    SheetConfig forSheet(int index, String name) {
        if (sheets == null || sheets.isEmpty()) return null;
        for (SheetConfig s : sheets) {
            if (s.sheetIndex() != null && s.sheetIndex() == index) return s;
            if (s.sheetName() != null && name != null && s.sheetName().equalsIgnoreCase(name)) return s;
        }
        return null;
    }

    record SheetConfig(
        Integer sheetIndex,
        String sheetName,
        Boolean selected,
        String profile,
        Integer headerRowIndex,
        Integer dataStartRowIndex,
        Boolean decodeTcvn3,
        Map<String, Integer> columnMap
    ) {}
}
