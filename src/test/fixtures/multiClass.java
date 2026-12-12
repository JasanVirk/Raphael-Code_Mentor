class Helper {
    static String greet() {
        String s = "public static void main(String[] args) { }"; // decoy in a string
        return s;
    }
}

public class multiClass {
    static class Inner {
        public static void main(String[] args) { }
    }

    public static void main(String[] args) {
        // class Fake { public static void main(String[] a) {} }
        if (args.length > 5) {
            System.out.println(Helper.greet());
        }
        System.out.println("multi ok");
    }
}
