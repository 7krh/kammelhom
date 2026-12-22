/** The most used passwords of 8 characters and more, in small letters. Repeats and rows of digits are found by rule. */
export const COMMON_PASSWORDS = new Set(
  `password password1 password12 password123 password1234 password! password1! p@ssword p@ssword1 p@ssw0rd p@ssw0rd1
  pa$$word pa$$w0rd passw0rd passw0rd1 passw0rd! password01 password2 password11 password99 passwords mypassword
  newpassword thepassword passport passwort qwertyui qwertyuiop qwerty12 qwerty123 qwerty1234 qwerty12345 qwerty123456
  qwerty!@# qwertyqwerty 123qweasd 123qweasdzxc 1234qwer 1234qwerasdf qwer1234 qwe123qwe qweasdzxc qweasd123 asdfghjk
  asdfghjkl asdf1234 asdfasdf zxcvbnm1 zxcvbnm123 zxcvbnm, 1qaz2wsx 1qaz2wsx3edc 1qazxsw2 zaq12wsx zaq1zaq1 !qaz2wsx
  1q2w3e4r 1q2w3e4r5t 1q2w3e4r5t6y q1w2e3r4 q1w2e3r4t5 q1w2e3r4t5y6 a1b2c3d4 a1b2c3d4e5 1a2b3c4d abcd1234 abc12345
  abc123456 abc123abc aa123456 aa12345678 aa123123 a1234567 a12345678 a123456789 1234567a 12345678a 123456789a
  12345678q 123456789q q1234567 q12345678 q123456789 123456aa 123456ab 123456abc 1234abcd 123abc123 abcdefgh abcdefg1
  abcdefghi abcdefghij iloveyou iloveyou1 iloveyou2 iloveyou! iloveu12 loveyou1 ilovegod ilovemyself sunshine sunshine1
  princess princess1 football football1 baseball baseball1 basketball superman superman1 spiderman batman123 starwars
  starwars1 pokemon1 pokemon123 minecraft minecraft1 fortnite fortnite1 whatever whatever1 trustno1 letmein1 letmein123
  welcome1 welcome123 welcome1! welcome01 changeme changeme1 changeme123 computer computer1 internet internet1
  samsung1 samsung123 iphone123 google123 facebook facebook1 facebook123 discord1 discord123 instagram snapchat
  michelle jennifer jessica1 jonathan danielle elizabeth michael1 charlie1 jordan23 liverpool liverpool1 chelsea1
  arsenal1 barcelona barcelona1 realmadrid realmadrid1 juventus manchester ronaldo7 cristiano ronaldo123 butterfly
  chocolate chocolate1 blink182 babygirl babygirl1 lovelove lover123 master123 monkey123 dragon123 dragon12 shadow123
  shadow12 killer123 hunter123 secret123 testtest test1234 test12345 testing1 testing123 tester123 guest123 guest1234
  user1234 admin123 admin1234 admin12345 admin@123 administrator root1234 rootroot login123 default1 access14 aaaaaaa1
  asd12345 asd123456 asd123asd zxc12345 zxc123456 zxc123zxc qaz12345 qazwsxedc qazwsx123 qazwsxedcrfv 147258369
  159753456 741852963 789456123 987654321 963852741 159357456 11223344 1122334455 112233445566 12344321 123454321
  12312312 1231234 123321123 123123123a 10203040 1020304050 11112222 11221122 00112233 13131313 14141414 20202020
  88888888a asdfqwer asdfghjkl1 asdfjkl; mohammed mohammed1 mohammed123 mohammad mohamed1 mohamed123 muhammad abdullah
  abdullah1 abdullah123 abdulaziz abdulrahman ahmed123 ahmed1234 ahmad123 khalid123 fahad123 faisal123 saudi123 saudi1234
  saudiarabia riyadh123 jeddah123 alhilal1 alhilal123 hilal1957 alnassr1 alnassr123 ittihad1 alahli123 allahakbar
  bismillah bismillah1 alhamdulillah habibi123 kammelhom baloot123 baloot1234`.split(/\s+/)
);
