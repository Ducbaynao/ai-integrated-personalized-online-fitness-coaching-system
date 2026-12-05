package com.fitnesscoaching.platform.modules.exercise.application.service;
import com.fitnesscoaching.platform.common.exception.ApplicationValidationException;
import com.fitnesscoaching.platform.common.exception.FieldErrorDto;
import com.fitnesscoaching.platform.common.storage.BinaryMediaStorage;
import javax.imageio.ImageIO;
import java.io.ByteArrayInputStream;
import java.util.List;
public final class ExerciseImageValidation {
    public static final int MAX_BYTES=BinaryMediaStorage.MAX_FILE_SIZE;
    public static final long MAX_PIXELS=16_000_000;
    private ExerciseImageValidation() {}
    public static String validate(byte[] bytes,String filename) {
        if(bytes==null || bytes.length==0 || bytes.length>MAX_BYTES || filename==null || filename.isBlank()
                || filename.length()>255 || filename.contains("/") || filename.contains("\\") || filename.contains("..")) throw invalid();
        try(var input=ImageIO.createImageInputStream(new ByteArrayInputStream(bytes))) {
            var readers=ImageIO.getImageReaders(input);
            if(!readers.hasNext()) throw invalid();
            var reader=readers.next();
            try {
                String format=reader.getFormatName().toLowerCase(java.util.Locale.ROOT);
                if(!format.equals("png") && !format.equals("jpeg")) throw invalid();
                reader.setInput(input,true,true);
                int w=reader.getWidth(0),h=reader.getHeight(0);
                if(w<1 || h<1 || (long)w*h>MAX_PIXELS || reader.read(0)==null) throw invalid();
                return format.equals("png")?"image/png":"image/jpeg";
            } finally { reader.dispose(); }
        } catch(ApplicationValidationException e) { throw e; }
          catch(Exception e) { throw invalid(); }
    }
    private static ApplicationValidationException invalid() {
        return new ApplicationValidationException("Use a valid PNG/JPEG up to 10 MiB and 16 megapixels",
            List.of(new FieldErrorDto("file","InvalidImage","Use a valid PNG/JPEG up to 10 MiB and 16 megapixels")));
    }
}
