package vn.ptqd.project;

import java.math.BigDecimal;
import java.util.*;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import com.fasterxml.jackson.databind.JsonNode;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/internal/v1/projects/{p}")
@Transactional
class Imports {
    private final ProjectStore s;
    private final IdentityClient identity;
    private final String policy;
    Imports(ProjectStore s, IdentityClient identity,@Value("${ptqd.import-policy}") String policy) {this.s=s;this.identity=identity;this.policy=policy;}
    record Row(@NotNull UUID rowId,@NotNull JsonNode sourceLocator,@NotNull JsonNode draftData) {}
    record Batch(@NotNull UUID actorId,@NotNull UUID batchId,@Min(0) long revision,@NotEmpty List<@Valid @NotNull Row> rows) {}
    @GetMapping("/membership")
    Map<String,Object> membership(@PathVariable UUID p,@RequestParam UUID employeeId,@RequestHeader("Authorization") String token,@RequestAttribute String requestId) {
        Actor a=identity.user(token,requestId);a.requireRole("EMPLOYEE");
        ApiFailure.require(a.id().equals(employeeId),403,"FORBIDDEN");
        return Map.of("membershipId",s.member(p,employeeId,false),"active",true);
    }
    private static String field(Row r,String name) {
        JsonNode v=r.draftData.get(name);
        return v==null || v.isNull()?null:v.asText().strip();
    }
    private static boolean missing(String value) {return value==null || value.isBlank();}
    private String parcelKey(Row r) {
        return s.encode(List.of(field(r,"locality"),field(r,"mapSheet"),field(r,"parcelNo")));
    }
    private String issue(Row r,UUID p,UUID m,UUID batchId) {
        for(String key:List.of("identityKey","fullName","locality","mapSheet","parcelNo"))
            if(missing(field(r,key))) return "MISSING_"+key;
        if(r.sourceLocator.isNull() || r.sourceLocator.isEmpty()) return "MISSING_SOURCE";
        String area=field(r,"areaM2");
        if(!missing(area)) try {
            if(new BigDecimal(area).signum()<0) return "INVALID_AREA";
        } catch(NumberFormatException e) {return "INVALID_AREA";}
        if(s.db.queryForObject("SELECT exists(SELECT 1 FROM imported_source_row WHERE batch_id=? AND row_id=?)",Boolean.class,batchId,r.rowId)) return "ROW_ALREADY_CONFIRMED";
        var citizens=s.db.queryForList("SELECT id,full_name,address FROM citizen WHERE identity_key=?",field(r,"identityKey"));
        if(citizens.isEmpty()) return null;
        var c=citizens.getFirst(); String address=field(r,"address");
        if(!c.get("full_name").equals(field(r,"fullName")) || (!missing(address) && c.get("address")!=null && !address.equals(c.get("address")))) return "IDENTITY_CONFLICT";
        var pcs=s.db.queryForList("SELECT id FROM project_citizen WHERE project_id=? AND citizen_id=?",p,c.get("id"));
        if(pcs.isEmpty()) return null;
        var pc=pcs.getFirst().get("id");
        if(s.db.queryForObject("SELECT exists(SELECT 1 FROM assignment WHERE project_citizen_id=? AND ended_at IS NULL AND membership_id<>?)",Boolean.class,pc,m)) return "ALREADY_ASSIGNED";
        if(s.db.queryForObject("SELECT exists(SELECT 1 FROM parcel WHERE project_citizen_id=? AND parcel_key=?)",Boolean.class,pc,parcelKey(r))) return "DUPLICATE_PARCEL";
        return null;
    }
    @PostMapping("/imports/validate")
    Map<String,Object> validate(@PathVariable UUID p,@RequestBody @Valid Batch b,@RequestAttribute String requestId) {
        identity.employee(b.actorId,requestId);UUID m=s.member(p,b.actorId,false);
        var valid=new ArrayList<UUID>(); var issues=new ArrayList<Map<String,Object>>(); var seen=new HashSet<String>();
        var names=new HashMap<String,String>(); var ids=new HashSet<UUID>();
        for(Row row:b.rows) {
            String reason=issue(row,p,m,b.batchId);
            if(reason==null) {
                String key=field(row,"identityKey"), name=field(row,"fullName");
                String old=names.putIfAbsent(key,name);
                if(old!=null && !old.equals(name)) reason="IDENTITY_CONFLICT";
                else if(!ids.add(row.rowId) || !seen.add(s.encode(List.of(key,parcelKey(row))))) reason="DUPLICATE_ROW";
            }
            if(reason==null) valid.add(row.rowId); else issues.add(Map.of("rowId",row.rowId,"code",reason));
        }
        return Map.of("validRows",valid,"issues",issues);
    }
    @PostMapping("/imports/commit")
    JsonNode commit(@PathVariable UUID p,@Valid @RequestBody Batch b,@RequestHeader("Idempotency-Key") String key,@RequestAttribute String requestId) throws Exception {
        ApiFailure.require("CENTER_RECORD".equals(policy),422,"PENDING_Q05");
        ApiFailure.require(!key.isBlank() && key.length()<=200,400,"INVALID_KEY");
        identity.employee(b.actorId,requestId);
        s.lockKey("commit:"+key);
        String hash=s.hash(List.of(p,b));
        var receipts=s.db.queryForList("SELECT payload_hash,response_data::text response FROM import_receipt WHERE idempotency_key=?",key);
        if(!receipts.isEmpty()) {
            ApiFailure.require(hash.equals(receipts.getFirst().get("payload_hash")),409,"KEY_CONFLICT");
            return s.json.readTree((String)receipts.getFirst().get("response"));
        }
        s.writable(b.actorId);
        s.one("SELECT id FROM project WHERE id=? FOR UPDATE",p);
        UUID m=s.member(p,b.actorId,true);
        int citizens=0,assignments=0;
        for(Row row:b.rows) {
            String err=issue(row,p,m,b.batchId);
            if(err!=null) throw new ApiFailure(err.startsWith("MISSING") || err.startsWith("INVALID")?422:409,err);
            String person=field(row,"identityKey");
            citizens+=s.db.update("INSERT INTO citizen(identity_key,full_name,address) VALUES(?,?,?) ON CONFLICT(identity_key) DO NOTHING",person,field(row,"fullName"),field(row,"address"));
            // Re-read after a competing insert from another project before linking the citizen.
            var c=s.one("SELECT id,full_name,address FROM citizen WHERE identity_key=? FOR SHARE",person);
            ApiFailure.require(c.get("full_name").equals(field(row,"fullName")) && (missing(field(row,"address")) || c.get("address")==null || c.get("address").equals(field(row,"address"))),409,"IDENTITY_CONFLICT");
            String ref=s.encode(Map.of("batchId",b.batchId,"rowId",row.rowId,"locator",row.sourceLocator));
            s.db.update("INSERT INTO project_citizen(project_id,citizen_id,source_ref) VALUES(?,?,?) ON CONFLICT DO NOTHING",p,c.get("id"),ref);
            UUID pc=(UUID)s.one("SELECT id FROM project_citizen WHERE project_id=? AND citizen_id=?",p,c.get("id")).get("id");
            assignments+=s.db.update("INSERT INTO assignment(project_id,project_citizen_id,membership_id,source_ref) VALUES(?,?,?,?) ON CONFLICT(project_citizen_id) WHERE ended_at IS NULL DO NOTHING",p,pc,m,ref);
            s.db.update("""
                INSERT INTO parcel(project_citizen_id,parcel_key,locality,parcel_no,map_sheet,area_m2,land_use,crops,characteristics,source_ref)
                VALUES(?,?,?,?,?,cast(nullif(?,'') AS numeric),?,?,?,?)
                """,pc,parcelKey(row),field(row,"locality"),field(row,"parcelNo"),field(row,"mapSheet"),field(row,"areaM2"),field(row,"landUse"),field(row,"crops"),field(row,"characteristics"),ref);
            s.db.update("INSERT INTO imported_source_row VALUES(?,?)",b.batchId,row.rowId);
        }
        var response=Map.of("receiptId",key,"createdCitizens",citizens,"createdParcels",b.rows.size(),"assignedCount",assignments);
        String data=s.encode(response);
        s.db.update("INSERT INTO import_receipt(idempotency_key,project_id,actor_id,batch_id,revision,payload_hash,response_data) VALUES(?,?,?,?,?,?,cast(? AS jsonb))",key,p,b.actorId,b.batchId,b.revision,hash,data);
        s.audit(p,b.actorId,"IMPORT_CONFIRMED","import_batch",b.batchId);
        return s.json.readTree(data);
    }
}
