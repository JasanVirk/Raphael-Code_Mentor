import java.util.ArrayList;
import java.util.List;

public class warningOnly {
    @SuppressWarnings("unused")
    public static void main(String[] args) {
        List raw = new ArrayList();
        raw.add("hello");
        System.out.println("done");
    }
}
