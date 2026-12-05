package com.fitnesscoaching.platform.modules.exercise.application.service;
import org.junit.jupiter.api.Test;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import javax.imageio.ImageIO;
import static org.assertj.core.api.Assertions.*;
class ExerciseImageValidationTest {
    @Test void requiresDecodedImageNotExtensionOrSignatureOnly() throws Exception {
        assertThatThrownBy(()->ExerciseImageValidation.validate("not png".getBytes(),"fake.png")).isInstanceOf(RuntimeException.class);
        assertThatThrownBy(()->ExerciseImageValidation.validate(new byte[]{(byte)137,80,78,71,13,10,26,10},"fake.png")).isInstanceOf(RuntimeException.class);
        assertThatThrownBy(()->ExerciseImageValidation.validate(new byte[0],"empty.png")).isInstanceOf(RuntimeException.class);
        try(var out=new ByteArrayOutputStream()) {
            ImageIO.write(new BufferedImage(2,2,BufferedImage.TYPE_INT_RGB),"png",out);
            assertThat(ExerciseImageValidation.validate(out.toByteArray(),"real.png")).isEqualTo("image/png");
            assertThatThrownBy(()->ExerciseImageValidation.validate(out.toByteArray(),"../real.png")).isInstanceOf(RuntimeException.class);
        }
    }
    @Test void rejectsGifAndExcessPixelCountBeforeFullDecode() throws Exception {
        try(var out=new ByteArrayOutputStream()) {
            ImageIO.write(new BufferedImage(1,1,BufferedImage.TYPE_INT_RGB),"gif",out);
            assertThatThrownBy(()->ExerciseImageValidation.validate(out.toByteArray(),"moving.gif")).isInstanceOf(RuntimeException.class);
        }
        try(var out=new ByteArrayOutputStream()) {
            ImageIO.write(new BufferedImage(4001,4000,BufferedImage.TYPE_BYTE_BINARY),"png",out);
            assertThatThrownBy(()->ExerciseImageValidation.validate(out.toByteArray(),"large.png")).isInstanceOf(RuntimeException.class);
        }
    }
}
