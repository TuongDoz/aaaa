package vn.ptqd.drs;

import java.io.OutputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.apache.poi.xwpf.usermodel.XWPFDocument;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.web.server.ResponseStatusException;
import static org.assertj.core.api.Assertions.*;

class OfficeReaderTest {
    @TempDir Path directory;
    final OfficeReader office=new OfficeReader();

    @Test void mapsVietnameseSpreadsheetHeadingsAndKeepsSource() throws Exception {
        Path file=directory.resolve("sample.xlsx");
        try(var book=new XSSFWorkbook(); OutputStream out=Files.newOutputStream(file)){
            var sheet=book.createSheet("Mẫu");
            var header=sheet.createRow(0);
            header.createCell(0).setCellValue("Mã người dân");
            header.createCell(1).setCellValue("Họ và tên");
            var row=sheet.createRow(1);
            row.createCell(0).setCellValue("P-01");
            row.createCell(1).setCellValue("Hồ sơ thử nghiệm");
            book.write(out);
        }
        var rows=office.read(file,"sample.xlsx");
        assertThat(rows).hasSize(1);
        assertThat(rows.getFirst().values()).containsEntry("identityKey","P-01").containsEntry("fullName","Hồ sơ thử nghiệm");
        assertThat(rows.getFirst().source().get("identityKey")).endsWith("A2");
    }

    @Test void mapsFullNameAddressAndAssignedEmployeeColumns() throws Exception {
        Path file=directory.resolve("assignee.xlsx");
        try(var book=new XSSFWorkbook(); OutputStream out=Files.newOutputStream(file)){
            var sheet=book.createSheet("DanhSach");
            var header=sheet.createRow(0);
            header.createCell(0).setCellValue("Họ và tên");
            header.createCell(1).setCellValue("Địa chỉ");
            header.createCell(2).setCellValue("Nhân viên phụ trách");
            var row=sheet.createRow(1);
            row.createCell(0).setCellValue("Nguyễn Văn A");
            row.createCell(1).setCellValue("Số 12 Đường Lê Lợi");
            row.createCell(2).setCellValue("Trần Thị B");
            book.write(out);
        }
        var rows=office.read(file,"assignee.xlsx");
        assertThat(rows).hasSize(1);
        assertThat(rows.getFirst().values())
            .containsEntry("fullName","Nguyễn Văn A")
            .containsEntry("address","Số 12 Đường Lê Lợi")
            .containsEntry("assignedEmployee","Trần Thị B");
    }

    @Test void readsGeneratedTayTuuSampleFixtures() throws Exception {
        for (String name : java.util.List.of(
                "tay-tuu-du-an-1-cong-vien-cong-nghe-so.xlsx",
                "tay-tuu-du-an-2-tai-dinh-cu-1-5ha.xlsx",
                "tay-tuu-du-an-3-vanh-dai-3-5.xlsx")) {
            Path p = Path.of("tests/fixtures/" + name);
            if (!Files.exists(p)) p = Path.of("../../tests/fixtures/" + name);
            assertThat(Files.exists(p)).isTrue();
            var rows = office.read(p, name);
            assertThat(rows).isNotEmpty();
            assertThat(rows.getFirst().values()).containsKeys("identityKey", "fullName", "address", "assignedEmployee", "locality", "mapSheet", "parcelNo", "areaM2");
        }
    }

    @Test void mapsWordTableWithoutTurningItsHeadingIntoAnImportRow() throws Exception {
        Path file=directory.resolve("sample.docx");
        try(var doc=new XWPFDocument(); OutputStream out=Files.newOutputStream(file)){
            doc.createParagraph().createRun().setText("Danh sách hồ sơ");
            var table=doc.createTable(2,2);
            table.getRow(0).getCell(0).setText("Địa bàn");
            table.getRow(0).getCell(1).setText("Số thửa");
            table.getRow(1).getCell(0).setText("Mẫu B");
            table.getRow(1).getCell(1).setText("004");
            doc.write(out);
        }
        var rows=office.read(file,"sample.docx");
        assertThat(rows).hasSize(1);
        assertThat(rows.getFirst().values()).containsEntry("locality","Mẫu B").containsEntry("parcelNo","004");
    }

    @Test void rejectsMismatchedContent() throws Exception {
        var file=Files.writeString(directory.resolve("fake.xlsx"),"not an Office file");
        assertThatExceptionOfType(ResponseStatusException.class).isThrownBy(()->office.check(file,"fake.xlsx"))
            .satisfies(error->assertThat(error.getStatusCode().value()).isEqualTo(415));
    }
}
