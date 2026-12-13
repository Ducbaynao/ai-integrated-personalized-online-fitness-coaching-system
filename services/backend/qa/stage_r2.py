"""Only apply to the disposable standalone Maven tree. Fail on source drift."""
def stage(root):
    src=root/"src/main/java"
    file=next(src.rglob("ContextInterpreter.java"))
    text=file.read_text(encoding="utf8")
    def edit(before,after):
        nonlocal text
        if text.count(before)!=1:
            raise RuntimeError("QA bridge source drift")
        text=text.replace(before,after)
    edit('double confidence,boolean negative,boolean corrected) {}','''Double confidence,boolean negative,boolean corrected,String origin,Boolean verified) {
        Fact(String name,String value,String evidence,String source,double confidence,boolean negative,boolean corrected){
            this(name,value,evidence,source,confidence,negative,corrected,"PARSER",false);
        }
        boolean acceptable(boolean aligned){
            boolean natural=Set.of("food","exercise","avoid","allergy").contains(name);
            if(!value.matches("[A-Za-z0-9_:./-]{1,40}") &&
                    !(aligned && natural && value.matches("[\\\\p{L}][\\\\p{L}0-9 ’'()-]{0,99}")))return false;
            if(!aligned)return confidence!=null && confidence>=0.8 && confidence<=1;
            return confidence==null && Boolean.TRUE.equals(verified) && "PROVIDER".equals(origin)
                && Set.of("DIRECT","DERIVED","NORMALIZED").contains(source);
        }
    }''')
    edit('List<String> conflicts,List<String> missing,boolean clarify) {}','''List<String> conflicts,List<String> missing,boolean clarify,String contract,String decision,Boolean executable) {}''')
    edit('List.of(),ask);','List.of(),ask,null,null,null);')
    edit('!fact.value().matches("[A-Za-z0-9_:./-]{1,40}") || !(fact.confidence()>=0.8 && fact.confidence()<=1)','!fact.acceptable(aligned)')
    edit('var out=new TreeMap<>(previous);','''boolean aligned=a.contract()!=null;
        if(aligned && (!"cv13-r2".equals(a.contract()) || !Boolean.FALSE.equals(a.executable())
            || !Set.of("VALID","PARTIAL").contains(a.decision())))return null;
        var out=new TreeMap<>(previous);''')
    edit('String blocker=decision.equals','String blocker=aligned && "PARTIAL".equals(a.decision())?"CONFLICT":decision.equals')
    edit('return new Result(Map.copyOf(out)', '''if(aligned && conflict){
            blocker="CONFLICT";
            ask="Bạn xác nhận lại phần thông tin chưa rõ nhé?";
        }
        return new Result(Map.copyOf(out)''')
    file.write_text(text,encoding="utf8")
    file=next(src.rglob("QaPreview.java"))
    text=file.read_text(encoding="utf8")
    edit('var previousFacts=new TreeMap<>(memory.fields);','''boolean aligned="cv13-r2".equals(result.answer().contract());
        if(aligned && "CREATE".equals(result.answer().intent()) && plans.isEmpty()
            && "PLAN".equals(result.scope()) && "WORKOUT".equals(result.answer().domain())) memory.creating=true;
        var previousFacts=new TreeMap<>(memory.fields);''')
    edit('}else answer=render(memory,plans,msg,text,tc,result);','''}else if(aligned && ("PARTIAL".equals(result.answer().decision()) || "CONFLICT".equals(result.blocker()))){
            memory.blocker="CONFLICT";
            memory.proposal=null;
            memory.target=null;
            var rejected=result.answer().conflicts();
            answer=rejected.contains("goal")?"Bạn xác nhận lại mục tiêu tập luyện nhé?":
                rejected.contains("allergy") || result.answer().missing().contains("allergy")?
                "Bạn cần tránh thực phẩm nào do dị ứng?":"Bạn xác nhận lại phần thông tin chưa rõ nhé?";
        }else if(aligned && "UPDATE".equals(result.answer().intent()) && memory.plan==null){
            answer="Bạn muốn chỉnh giáo án nào?";
        }else answer=render(memory,plans,msg,text,tc,result);''')
    file.write_text(text,encoding="utf8")
