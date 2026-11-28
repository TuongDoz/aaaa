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
