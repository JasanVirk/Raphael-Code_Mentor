import java.util.Scanner;

public class stdinReader {
    public static void main(String[] args) {
        Scanner in = new Scanner(System.in);
        System.out.println(in.hasNextLine() ? "got input" : "no input");
    }
}
