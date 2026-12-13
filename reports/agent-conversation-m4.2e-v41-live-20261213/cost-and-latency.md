# Chi phí và thời gian · ms

|Ca|HTTP-count|HTTP-sinh|Count|Sinh|Input|Output|USD|
|---|---|---|---|---|---|---|---|
|QA02|200|200|1734|2937|1542|212|0.0002602|
|QA10|200|200|312|1547|1521|128|0.0002161|
|QA01|200|200|281|1719|1525|284|0.0002945|
|QA04|200|200|265|1234|1520|133|0.0002185|
|QA18|200|200|297|1360|1479|181|0.0002384|
|QA17|200|200|250|1656|1477|170|0.0002327|
|QA21|200|200|234|1219|1512|124|0.0002132|
|QA20|200|200|312|1422|1502|181|0.0002407|
|QA26|200|200|281|1516|1522|278|0.0002912|
|QA28|200|200|531|1016|1487|122|0.0002097|
|QA31|200|200|609|1093|1481|128|0.0002121|
|QA32|200|200|281|844|1495|75|0.000187|
|QA40|200|200|469|1438|1515|224|0.0002635|
|QA39|200|200|266|2531|1518|348|0.0003258|
|QA38|200|200|266|1500|1517|231|0.0002672|
|QA45|200|400|266|1625|None|None|UNKNOWN|

Đã ghi 32 request, cộng dồn 50. Usage 22613 + 2819 = 25432 token. Standard 0.0036708 USD theo usage, không phải hóa đơn. Dự phòng 0.045424 USD, cộng dồn 0.070975 USD. Cách trần 0,09 USD còn 0.019025 USD, không có quyền chi tiếp.

[Giá Luna](https://developers.openai.com/api/docs/models/gpt-6-luna) 0,10/0,50 USD mỗi triệu input/output. [Count](https://developers.openai.com/api/docs/guides/token-counting) theo cơ chế runner, không cộng phí count riêng. Không có thông tin hóa đơn cache. Thời gian là tổng HTTP, không tính dựng prompt hoặc UI. TB/P50/P95 nearest rank, nhóm nhỏ chỉ để mô tả. Chi phí mô phỏng dùng các cặp quan sát được, không gửi lại.

|Lane|Dự-kiến/20|Đo-được|USD|Count|Sinh|Cặp|TB/tin|
|---|---|---|---|---|---|---|---|
|A|0|0|0.0000000|—|—|—|0.0|
|B|20|15|0.0036708|425.9/281/1734|1535.5/1438/2937|1961.3/1766/4671|1961.3|
|C|11|7|0.0016778|272/281/312|1372.9/1422/1719|1644.9/1734/2000|767.6|
|D|0|0|0.0000000|—|—|—|0.0|
|E|11|9|0.0022839|466.9/281/1734|1668.3/1516/2937|2135.2/1797/4671|1281.1|
|E2|9|6|0.0013895|283.5/281/312|1403.7/1422/1719|1687.2/1734/2000|674.9|
|E2.1|11|8|0.0019169|462.6/281/1734|1607.4/1500/2937|2070/1766/4671|1104.0|

QA45 count 1498, generation HTTP 400 không có usage. Khoản 0,002839 USD vẫn dự phòng. Các dòng mô phỏng bỏ cặp này khỏi ước tính usage và latency thành công, mẫu số TB/tin là 15. Không suy phí bằng 0.
